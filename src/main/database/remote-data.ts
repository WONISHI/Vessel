import Database from 'better-sqlite3'
import { measureDatabasePhase, reportDatabaseTiming } from './performance'
import { Client, type ClientConfig } from 'pg'
import { join, resolve } from 'node:path'
import { domainConnection, inRemoteMemory, type DataReadOptions, type RemoteDataBackend } from './data-domain'
import { encodeSyncRow, remoteTableName } from '../sync/database-sync/local-data'
import { STORAGE_DATABASES } from './storage-browser'
import type { BrowserBookmark } from '@vessel/type'
import { isSiteIcon } from '../../shared/site-icon'
import { TRANSIT_STATE_KEY } from '../../shared/transit-state'
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`
type Cell = { type: string; value: string | number | null }
const decode = (row: Record<string, Cell>) => Object.fromEntries(Object.entries(row).map(([key, cell]) => [key,
  cell.type === 'blob' ? Buffer.from(String(cell.value), 'base64') : cell.type === 'integer' ? BigInt(String(cell.value)) : cell.value
]))

/** In-memory copy of one remote database, reused by operations that start shortly after it was downloaded. */
interface Snapshot { tables: Set<string>; at: number; db: Database.Database; baselines: Map<string, string>; sequenceBaseline: string; fingerprints: Map<string, string>; remoteRows: Map<string, Map<string, string>> }
const SNAPSHOT_TTL = 15_000
const canonicalRow = (value: string) => JSON.stringify(Object.entries(JSON.parse(value)).sort(([a], [b]) => a.localeCompare(b)))
const SEQUENCES_KEY = '\0sequences'
/** Keeps the user-facing wording but names the real cause (first line only) so failures can be diagnosed. */
function remoteFailure(error: unknown) {
  console.error('[remote-data]', error)
  const detail = (error instanceof Error ? error.message : String(error)).split('\n')[0].trim().slice(0, 160)
  return new Error(`远程数据库操作失败，请检查连接后重试；本次修改未写入本地${detail ? `（原因：${detail}）` : ''}`)
}
class SnapshotConflict extends Error { constructor() { super('远程数据已被其他设备修改，请重试；本次修改未保存') } }

/** PostgreSQL is authoritative. SQLite is a short-lived, in-memory SQL compatibility layer only. */
export class RemoteDomainData implements RemoteDataBackend {
  private closed = false
  private prepared = new Set<string>()
  private client?: Client
  private queue = Promise.resolve()
  private lanes = new Map<string, RemoteDomainData>()
  private databaseQueues = new Map<string, Promise<void>>()
  private reader?: RemoteDomainData
  private startupGeneration = 0
  private startupStates = new Map<string, { at: number; value: unknown }>()
  private startupBookmarks?: { at: number; items: BrowserBookmark[] }
  private bookmarkRead?: Promise<BrowserBookmark[]>
  private stateReads = new Map<string, Promise<unknown>>()
  private inserts = new WeakMap<Database.Database, Map<string, Database.Statement>>()
  private snapshots = new Map<string, Snapshot>()
  constructor(private directory: string, private accountId: string, private options: ClientConfig, private factory: (options: ClientConfig) => Client = options => new Client(options)) {}
  /** Downloads the tables every window reads right after login so those first reads are served from the snapshot cache. */
  async warm(): Promise<void> {
    await this.run(['vessel.db'], () => undefined, { readTables: { 'vessel.db': ['app_state', 'workspaces', 'workspace_open_records', 'devices'] } })
  }
  async run<T>(names: string[], action: () => T | Promise<T>, options?: DataReadOptions): Promise<T> {
    if (this.closed) throw new Error('远程数据域已关闭，请重新登录')
    const databases = [...new Set(names)].sort()
    for (const name of databases) if (!(STORAGE_DATABASES as readonly string[]).includes(name)) throw new Error('不支持的数据域数据库')
    return this.schedule(databases, client => this.runTransaction(client, databases, action, options))
  }
  private async schedule<T>(databases: string[], action: (client: Client) => Promise<T>): Promise<T> {
    // Serialize only overlapping databases. A slow clipboard request cannot block todos or API collections.
    const previous = databases.map(name => this.databaseQueues.get(name) ?? Promise.resolve())
    let release!: () => void
    const barrier = new Promise<void>(resolve => { release = resolve })
    for (const name of databases) this.databaseQueues.set(name, barrier)
    const queuedAt = performance.now()
    await Promise.all(previous)
    reportDatabaseTiming('queue', queuedAt, { databases: databases.join(',') })
    try {
      if (this.closed) throw new Error('远程数据域已关闭，请重新登录')
      const laneKey = databases.length === 1 ? databases[0] : '*'
      let lane = this.lanes.get(laneKey)
      if (!lane) { lane = new RemoteDomainData(this.directory, this.accountId, this.options, this.factory); this.lanes.set(laneKey, lane) }
      return await lane.withClient(action)
    } finally {
      release()
      for (const name of databases) if (this.databaseQueues.get(name) === barrier) this.databaseQueues.delete(name)
    }
  }
  /** Reuse one authenticated TLS connection; serialize transactions so callers never share a transaction. */
  private async withClient<T>(action: (client: Client) => Promise<T>): Promise<T> {
    const previous = this.queue
    let release!: () => void
    this.queue = new Promise<void>(resolve => { release = resolve })
    await previous
    try {
      if (this.closed) throw new Error('远程数据域已关闭，请重新登录')
      if (!this.client) {
        const client = this.factory(this.options)
        client.on('error', () => {
          if (this.client === client) this.client = undefined
          void client.end().catch(() => {})
        })
        this.client = client
        await measureDatabasePhase('connect', () => client.connect())
      }
      return await action(this.client)
    } catch (error) {
      // The connection is healthy; only the caller's stale snapshot was rejected.
      if (error instanceof SnapshotConflict) throw error
      const client = this.client
      this.client = undefined
      await client?.end().catch(() => {})
      throw remoteFailure(error)
    } finally { release() }
  }
  /** A separate read connection keeps small startup reads out of the business transaction queue. */
  private readConnection() {
    if (this.closed) throw new Error('远程数据域已关闭，请重新登录')
    return this.reader ??= new RemoteDomainData(this.directory, this.accountId, this.options, this.factory)
  }
  readBookmarks(): Promise<BrowserBookmark[]> {
    if (this.startupBookmarks && Date.now() - this.startupBookmarks.at < 5000) return Promise.resolve(this.startupBookmarks.items)
    if (this.bookmarkRead) return this.bookmarkRead
    const operation = this.readConnection().withClient(async client => {
      const table = quote(remoteTableName('browser-history.sqlite', 'bookmarks'))
      try {
        const { rows } = await client.query<BrowserBookmark>(`SELECT data->'url'->>'value' AS url,data->'title'->>'value' AS title,data->'favicon'->>'value' AS favicon FROM vessel_data.${table} WHERE account_id=$1 ORDER BY row_key`, [this.accountId])
        return rows.map(({ url, title, favicon }) => ({ url, title, ...(isSiteIcon(favicon) ? { favicon } : {}) }))
      } catch (error) {
        if ((error as { code?: string }).code === '42P01') return []
        throw error
      }
    })
    this.bookmarkRead = operation
    void operation.finally(() => { if (this.bookmarkRead === operation) this.bookmarkRead = undefined }).catch(() => {})
    return operation
  }
  /** Start while the vault unlocks, so renderer restoration uses already fetched domain data. */
  async warmStartup() {
    const generation = this.startupGeneration
    const keys = ['workspace-last', 'welcome:lastWorkspace', 'navigation:last-route', TRANSIT_STATE_KEY]
    const settings = this.readConnection().withClient(async client => {
      const table = quote(remoteTableName('vessel.db', 'app_state'))
      try {
        const { rows } = await client.query(`SELECT data->'key'->>'value' AS key,data->'value_json'->>'value' AS value_json FROM vessel_data.${table} WHERE account_id=$1 AND data->'key'->>'value'=ANY($2::text[])`, [this.accountId, keys])
        if (generation !== this.startupGeneration) return
        for (const key of keys) {
          const value = rows.find(row => row.key === key)?.value_json
          this.startupStates.set(key, { at: Date.now(), value: value == null ? null : JSON.parse(value) })
        }
      } catch (error) { if ((error as { code?: string }).code !== '42P01') throw error }
    })
    await Promise.all([settings, this.readBookmarks().then(items => { if (generation === this.startupGeneration) this.startupBookmarks = { at: Date.now(), items } })])
  }
  /** Update a setting without reconstructing unrelated workspace/session tables. */
  async writeState(key: string, value: unknown) {
    const valueJson = JSON.stringify(value)
    if (valueJson === undefined) throw new Error('应用状态不能保存 undefined')
    const local = domainConnection(join(this.directory, 'vessel.db'))
    const deviceId = local?.prepare("SELECT value FROM app_metadata WHERE key='device.id'").pluck().get()
    if (typeof deviceId !== 'string') throw new Error('应用状态缺少当前设备 ID')
    return this.schedule(['vessel.db'], async client => {
      const table = quote(remoteTableName('vessel.db', 'app_state'))
      let transaction = false
      try {
        await client.query('BEGIN'); transaction = true
        await client.query('SELECT pg_advisory_xact_lock_shared(hashtext($1)),pg_advisory_xact_lock(hashtext($2))', [this.accountId, `${this.accountId}/vessel.db`])
        const now = new Date().toISOString()
        const data = encodeSyncRow({ key, value_json: valueJson, device_id: deviceId, created_at: now, updated_at: now })
        await client.query(`WITH existing AS (SELECT row_key,data FROM vessel_data.${table} WHERE account_id=$1 AND data->'key'->>'value'=$2 LIMIT 1), next AS (SELECT COALESCE((SELECT row_key FROM existing),(SELECT COALESCE(MAX(row_key),-1)+1 FROM vessel_data.${table} WHERE account_id=$1)) AS row_key) INSERT INTO vessel_data.${table} AS target(account_id,row_key,data) SELECT $1,row_key,$3::jsonb FROM next ON CONFLICT(account_id,row_key) DO UPDATE SET data=excluded.data || jsonb_build_object('created_at',target.data->'created_at')`, [this.accountId, key, data])
        await client.query('COMMIT'); transaction = false
        this.startupGeneration++
        this.drop('vessel.db')
        this.startupStates.delete(key)
      } catch (error) {
        if (transaction) await client.query('ROLLBACK').catch(() => {})
        throw error
      }
    })
  }
  /** Fetch a single JSON setting without rebuilding SQLite or downloading unrelated tables. */
  readState(key: string): Promise<unknown> {
    const cached = this.startupStates.get(key)
    if (cached && Date.now() - cached.at < 5000) return Promise.resolve(cached.value)
    const pending = this.stateReads.get(key)
    if (pending) return pending
    const operation = this.readConnection().withClient(async client => {
      const table = quote(remoteTableName('vessel.db', 'app_state'))
      const query = () => client.query(`SELECT data->'value_json'->>'value' AS value_json FROM vessel_data.${table} WHERE account_id=$1 AND data->'key'->>'value'=$2 LIMIT 1`, [this.accountId, key])
      let result
      try { result = await query() }
      catch (error) {
        if ((error as { code?: string }).code !== '42P01') throw error
        await client.query(`CREATE SCHEMA IF NOT EXISTS vessel_data; CREATE TABLE IF NOT EXISTS vessel_data.${table} (account_id UUID NOT NULL REFERENCES vessel_sync.accounts(id), row_key BIGINT NOT NULL, data JSONB NOT NULL, PRIMARY KEY(account_id,row_key))`)
        result = await query()
      }
      const value = result.rows[0]?.value_json
      return value == null ? null : JSON.parse(value)
    })
    this.stateReads.set(key, operation)
    void operation.finally(() => { if (this.stateReads.get(key) === operation) this.stateReads.delete(key) }).catch(() => {})
    return operation
  }
  private async runTransaction<T>(client: Client, databases: string[], action: () => T | Promise<T>, options?: DataReadOptions): Promise<T> {
    const memory = new Map<string, Database.Database>()
    const snapshots = new Map<string, Snapshot>()
    const reused = new Set<string>()
    const dirty = new Set<string>()
    const missing = databases.filter(name => !this.usable(name, options?.readTables[name]))
    let transaction = false
    let fetchedBytes = 0
    try {
      // Only databases without a recent snapshot are downloaded; a run served entirely from snapshots needs no round trip.
      if (missing.length) {
        const downloadStarted = performance.now()
        const unprepared = missing.filter(name => !this.prepared.has(name))
        if (unprepared.length) {
          // Release the cross-account schema lock BEFORE downloading or running business work.
          await client.query('BEGIN'); transaction = true
          await client.query('SELECT pg_advisory_xact_lock(736514831); CREATE SCHEMA IF NOT EXISTS vessel_data; CREATE TABLE IF NOT EXISTS vessel_data.sequences (account_id UUID NOT NULL REFERENCES vessel_sync.accounts(id), database_name TEXT NOT NULL, data JSONB NOT NULL, PRIMARY KEY(account_id,database_name))')
          const statements: string[] = []
          for (const name of unprepared) {
            const local = domainConnection(resolve(join(this.directory, name)))
            if (!local?.open) throw new Error(`数据库 ${name} 尚未初始化`)
            const tables = local.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]
            statements.push(...tables.map(({ name: table }) => `CREATE TABLE IF NOT EXISTS vessel_data.${quote(remoteTableName(name, table))} (account_id UUID NOT NULL REFERENCES vessel_sync.accounts(id), row_key BIGINT NOT NULL, data JSONB NOT NULL, PRIMARY KEY(account_id,row_key))`))
          }
          if (statements.length) await client.query(statements.join('; '))
          await client.query('COMMIT'); transaction = false
          for (const name of unprepared) this.prepared.add(name)
        }
        await client.query('BEGIN'); transaction = true
        await client.query('SELECT pg_advisory_xact_lock_shared(hashtext($1))', [this.accountId])
        for (const name of missing) {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${this.accountId}/${name}`])
        const path = resolve(join(this.directory, name)), local = domainConnection(path)
        if (!local?.open) throw new Error(`数据库 ${name} 尚未初始化`)
        const db = new Database(':memory:')
        db.pragma('foreign_keys = OFF')
        memory.set(path, db)
        const snapshot: Snapshot = { tables: new Set(), at: Date.now(), db, baselines: new Map(), sequenceBaseline: '', fingerprints: new Map(), remoteRows: new Map() }
        snapshots.set(name, snapshot)
        const definitions = local.prepare("SELECT name,sql,type FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND type IN ('table','index') ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name").all() as { name: string; sql: string; type: string }[]
        for (const definition of definitions) db.exec(definition.sql)
        db.pragma(`user_version = ${Number(local.pragma("user_version", { simple: true }))}`)
        const available = definitions.filter(definition => definition.type === 'table')
        const metadata = name === 'vessel.db' ? local.prepare("SELECT * FROM app_metadata WHERE key='device.id'").get() as Record<string, unknown> | undefined : undefined
        const deviceId = metadata?.value
        const requested = options?.readTables[name]
        if (options && (!requested || requested.some(table => !available.some(value => value.name === table)))) throw new Error('只读数据表范围无效')
        // Retain already-loaded tables while expanding a fresh partial snapshot.
        const previous = this.snapshots.get(name)
        const wanted = requested ? new Set([...requested, ...(previous && Date.now() - previous.at < SNAPSHOT_TTL ? previous.tables : [])]) : undefined
        const tables = available.filter(table => !wanted || wanted.has(table.name))
        snapshot.tables = new Set(tables.map(table => table.name))
        const branches = tables.map(({ name: table }, index) => `SELECT ${index}::int AS table_index,row_key,data FROM vessel_data.${quote(remoteTableName(name, table))} WHERE account_id=$1`)
        branches.push('SELECT -1::int AS table_index,0::bigint AS row_key,data FROM vessel_data.sequences WHERE account_id=$1 AND database_name=$2')
        const fetched = await client.query(branches.join(' UNION ALL ') + ' ORDER BY table_index,row_key', [this.accountId, name])
        const grouped = new Map<number, unknown[]>()
        const remoteRows = new Map<number, Map<string, string>>()
        for (const { table_index: index, row_key: rowKey, data } of fetched.rows) {
          fetchedBytes += Buffer.byteLength(typeof data === 'string' ? data : JSON.stringify(data))
          if (fetchedBytes > 256 * 1024 * 1024) throw new Error('远程数据超过当前可处理的大小')
          const rows = grouped.get(index) ?? []
          rows.push(typeof data === 'string' ? JSON.parse(data) : data)
          grouped.set(index, rows)
          if (index >= 0) {
            const keyed = remoteRows.get(index) ?? new Map<string, string>()
            keyed.set(String(rowKey), canonicalRow(encodeSyncRow(decode(rows[rows.length - 1] as Record<string, Cell>))))
            remoteRows.set(index, keyed)
          }
        }
        for (const [index, { name: table }] of tables.entries()) {
          for (const data of grouped.get(index) ?? []) {
            const row = decode(data as Record<string, Cell>)
            // Older direct app-state writes omitted this required SQLite column.
            if (name === 'vessel.db' && table === 'app_state' && row.device_id == null && typeof deviceId === 'string') row.device_id = deviceId
            this.insert(db, table, row)
          }
          snapshot.remoteRows.set(table, remoteRows.get(index) ?? new Map())
          snapshot.fingerprints.set(table, JSON.stringify(grouped.get(index) ?? []))
          snapshot.baselines.set(`${path}/${table}`, JSON.stringify((db.prepare(`SELECT * FROM ${quote(table)}`).safeIntegers(true).all() as Record<string, unknown>[]).map(encodeSyncRow)))
        }
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'").get()) {
          db.exec('DELETE FROM sqlite_sequence')
          for (const row of (grouped.get(-1)?.[0] ?? []) as Record<string, Cell>[]) this.insert(db, 'sqlite_sequence', decode(row))
        }
        snapshot.sequenceBaseline = JSON.stringify(this.sequences(db))
        snapshot.fingerprints.set(SEQUENCES_KEY, JSON.stringify(grouped.get(-1) ?? []))
        // Preserve this running process's device/session identity, without importing local business data.
        if (name === 'vessel.db') {
          if (metadata) this.insert(db, 'app_metadata', metadata, true)
          if (typeof deviceId === 'string') {
            const device = local.prepare('SELECT * FROM devices WHERE id=?').get(deviceId) as Record<string, unknown> | undefined
            if (device) this.insert(db, 'devices', device, true)
            for (const session of local.prepare('SELECT * FROM app_sessions WHERE device_id=? AND ended_at IS NULL').all(deviceId) as Record<string, unknown>[]) this.insert(db, 'app_sessions', session, true)
          }
        }
        db.pragma('foreign_keys = ON')
        }
        reportDatabaseTiming('snapshot-load', downloadStarted, { databases: missing.join(','), bytes: fetchedBytes })
      }
      for (const name of databases) {
        if (snapshots.has(name)) continue
        const snapshot = this.snapshots.get(name)!
        snapshots.set(name, snapshot); reused.add(name)
        memory.set(resolve(join(this.directory, name)), snapshot.db)
      }
      // total_changes includes trigger writes and avoids serializing every table on pure reads.
      const changesBefore = new Map([...memory].map(([path, db]) => [path, db.prepare('SELECT total_changes() AS n').get() as { n: number }]))
      let result: T
      if (options) for (const db of memory.values()) db.pragma('query_only = ON')
      try { result = await inRemoteMemory(memory, action) }
      finally { if (options) for (const db of memory.values()) db.pragma('query_only = OFF') }
      let totalBytes = 0
      const writes: { name: string; db: Database.Database; changed: { table: string; encoded: string[] }[]; sequenceRows?: string }[] = []
      for (const [path, db] of memory) {
        const name = databases.find(value => resolve(join(this.directory, value)) === path)!
        if (options) continue
        const snapshot = snapshots.get(name)!
        if (reused.has(name) && (db.prepare('SELECT total_changes() AS n').get() as { n: number }).n === changesBefore.get(path)!.n) continue
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]
        const changed: { table: string; encoded: string[] }[] = []
        for (const { name: table } of tables) {
          const encoded = (db.prepare(`SELECT * FROM ${quote(table)}`).safeIntegers(true).all() as Record<string, unknown>[]).map(encodeSyncRow)
          if (JSON.stringify(encoded) !== snapshot.baselines.get(`${path}/${table}`)) changed.push({ table, encoded })
        }
        const sequenceRows = JSON.stringify(this.sequences(db))
        if (changed.length || sequenceRows !== snapshot.sequenceBaseline) writes.push({ name, db, changed, sequenceRows: sequenceRows !== snapshot.sequenceBaseline ? sequenceRows : undefined })
      }
      if (writes.length) {
        if (!transaction) {
          await client.query('BEGIN'); transaction = true
          await client.query('SELECT pg_advisory_xact_lock_shared(hashtext($1))', [this.accountId])
          for (const { name } of writes) await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${this.accountId}/${name}`])
        }
        for (const { name, changed, sequenceRows } of writes) {
          // A reused snapshot may be older than another device's write; never overwrite data we have not seen.
          if (reused.has(name)) await this.verify(client, name, snapshots.get(name)!, changed.map(({ table }) => table), sequenceRows !== undefined)
          dirty.add(name)
          for (const { table, encoded } of changed) {
            const remote = quote(remoteTableName(name, table)), batch: { key: string; value: string }[] = []
            // row_key is the serialized row position. Keep unchanged positions and remove only obsolete keys.
            const previousRows = snapshots.get(name)!.remoteRows.get(table) ?? new Map<string, string>()
            const removed = [...previousRows.keys()].filter(key => !/^(0|[1-9][0-9]*)$/.test(key) || BigInt(key) >= BigInt(encoded.length))
            if (removed.length) await client.query(`DELETE FROM vessel_data.${remote} WHERE account_id=$1 AND row_key=ANY($2::bigint[])`, [this.accountId, removed])
            let index = 0
            const flush = async () => {
              if (!batch.length) return
              await client.query(`INSERT INTO vessel_data.${remote}(account_id,row_key,data) SELECT $1,x.key::bigint,x.value::jsonb FROM jsonb_to_recordset($2::jsonb) AS x(key text,value text) ON CONFLICT(account_id,row_key) DO UPDATE SET data=excluded.data`, [this.accountId, JSON.stringify(batch)])
              batch.length = 0
            }
            for (const value of encoded) {
              totalBytes += Buffer.byteLength(value)
              if (totalBytes > 256 * 1024 * 1024) throw new Error('远程数据操作超过 256 MB，未保存本次修改')
              const key = String(index++)
              if (previousRows.get(key) === canonicalRow(value)) continue
              batch.push({ key, value })
              if (batch.length === 200) await flush()
            }
            await flush()
          }
          if (sequenceRows !== undefined) await client.query('INSERT INTO vessel_data.sequences(account_id,database_name,data) VALUES($1,$2,$3::jsonb) ON CONFLICT(account_id,database_name) DO UPDATE SET data=excluded.data', [this.accountId, name, sequenceRows])
        }
      }
      if (transaction) { await client.query('COMMIT'); transaction = false }
      for (const name of missing) this.prepared.add(name)
      for (const name of databases) {
        const snapshot = snapshots.get(name)!
        if (dirty.has(name)) {
          if (name === 'vessel.db') { this.startupGeneration++; this.startupStates.clear() }
          if (name === 'browser-history.sqlite') this.startupBookmarks = undefined
          const write = writes.find(value => value.name === name)!
          const path = resolve(join(this.directory, name))
          for (const { table, encoded } of write.changed) {
            snapshot.baselines.set(`${path}/${table}`, JSON.stringify(encoded))
            snapshot.fingerprints.set(table, JSON.stringify(encoded.map(value => JSON.parse(value))))
            snapshot.remoteRows.set(table, new Map(encoded.map((value, index) => [String(index), canonicalRow(value)])))
          }
          if (write.sequenceRows !== undefined) {
            snapshot.sequenceBaseline = write.sequenceRows
            snapshot.fingerprints.set(SEQUENCES_KEY, JSON.stringify([JSON.parse(write.sequenceRows)]))
          }
        }
        // Keep the original fetch timestamp: writes must not indefinitely hide other devices' changes.
        if (this.snapshots.get(name) !== snapshot) this.drop(name)
        this.snapshots.set(name, snapshot)
      }
      return result
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      for (const name of databases) this.drop(name)
      if (error instanceof SnapshotConflict) throw error
      throw remoteFailure(error)
    } finally {
      for (const [name, snapshot] of snapshots) if (this.snapshots.get(name) !== snapshot && snapshot.db.open) snapshot.db.close()
    }
  }
  private async verify(client: Client, name: string, snapshot: Snapshot, tables: string[], sequences: boolean) {
    const normalize = (value: unknown): unknown => Array.isArray(value) ? value.map(normalize) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, cell]) => [key, normalize(cell)])) : value
    const parse = (rows: { data: unknown }[]) => JSON.stringify(normalize(rows.map(({ data }) => typeof data === 'string' ? JSON.parse(data) : data)))
    const fingerprint = (key: string) => JSON.stringify(normalize(JSON.parse(snapshot.fingerprints.get(key) ?? '[]')))
    for (const table of tables) {
      const { rows } = await client.query(`SELECT data FROM vessel_data.${quote(remoteTableName(name, table))} WHERE account_id=$1 ORDER BY row_key`, [this.accountId])
      if (parse(rows) !== fingerprint(table)) throw new SnapshotConflict()
    }
    if (sequences) {
      const { rows } = await client.query('SELECT data FROM vessel_data.sequences WHERE account_id=$1 AND database_name=$2', [this.accountId, name])
      if (parse(rows) !== fingerprint(SEQUENCES_KEY)) throw new SnapshotConflict()
    }
  }
  private usable(name: string, tables?: string[]) {
    const snapshot = this.snapshots.get(name)
    if (!snapshot || !snapshot.db.open || Date.now() - snapshot.at >= SNAPSHOT_TTL) return false
    const required = tables ?? (domainConnection(resolve(join(this.directory, name)))?.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[] | undefined)?.map(value => value.name) ?? []
    return required.every(table => snapshot.tables.has(table))
  }
  private drop(name: string) {
    const snapshot = this.snapshots.get(name)
    this.snapshots.delete(name)
    if (snapshot?.db.open) snapshot.db.close()
  }
  /** Forget cached snapshots, e.g. after the remote rows were changed outside this backend. */
  invalidate() { this.startupGeneration++; this.startupStates.clear(); this.startupBookmarks = undefined; for (const name of [...this.snapshots.keys()]) this.drop(name) }
  private insert(db: Database.Database, table: string, row: Record<string, unknown>, ignore = false) {
    const keys = Object.keys(row)
    if (!keys.length) return
    let statements = this.inserts.get(db)
    if (!statements) { statements = new Map(); this.inserts.set(db, statements) }
    const sql = `INSERT ${ignore ? 'OR IGNORE ' : ''}INTO ${quote(table)} (${keys.map(quote).join(',')}) VALUES (${keys.map(() => '?').join(',')})`
    let statement = statements.get(sql)
    if (!statement) { statement = db.prepare(sql); statements.set(sql, statement) }
    statement.run(...keys.map(key => row[key]) as (string | number | bigint | Buffer | null)[])
  }
  private sequences(db: Database.Database) {
    return db.prepare("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'").get()
      ? (db.prepare('SELECT * FROM sqlite_sequence').safeIntegers(true).all() as Record<string, unknown>[]).map(row => JSON.parse(encodeSyncRow(row))) : []
  }
  async close() { this.closed = true; await Promise.all([...this.databaseQueues.values()]); await this.queue; await Promise.all([...this.lanes.values()].map(lane => lane.close())); await this.reader?.close(); this.invalidate(); const client = this.client; this.client = undefined; await client?.end().catch(() => {}) }
}
