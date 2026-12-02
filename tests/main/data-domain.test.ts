import { afterEach, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { TodoStore } from '@main/modules/todos/store'
import { assertDataClient, createDomainDatabase, inRemoteMemory, notifyDataDomainChanged, readDataState, registerDataClient, runDataOperation, switchDataDomain, warmDataDomain, withDataDomainLease } from '@main/database/data-domain'
import { encodeSyncRow, remoteTableName } from '@main/sync/database-sync/local-data'
import { RemoteDomainData } from '@main/database/remote-data'
import { DATABASE_MIGRATIONS } from '@main/database/database-schema'
import { TRANSIT_STATE_KEY } from '../../src/shared/transit-state'
const cleanups: (() => void)[] = []
afterEach(async () => { await switchDataDomain(); registerDataClient(0); for (const cleanup of cleanups.splice(0).reverse()) cleanup() })
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'vessel-domain-test-'))
  cleanups.push(() => rmSync(directory, { recursive: true, force: true }))
  const path = join(directory, 'todos.sqlite'), store = new TodoStore(path)
  cleanups.push(() => store.close())
  store.add('2026-11-27', 'local')
  return { directory, path, store }
}
function appStateFixture() {
  const { directory } = fixture()
  const db = createDomainDatabase(join(directory, 'vessel.db'))
  cleanups.push(() => db.close())
  db.exec(DATABASE_MIGRATIONS[0].sql)
  db.prepare('INSERT INTO app_metadata VALUES (?, ?, ?)').run('device.id', 'current-device', '2026-12-01')
  return { directory, db }
}
it('runs business SQL against the selected remote memory and preserves local rows on logout', async () => {
  const { path, store } = fixture(), remote = new Database(':memory:')
  remote.exec('CREATE TABLE todos(id INTEGER PRIMARY KEY, date TEXT, title TEXT, completed INTEGER); INSERT INTO todos VALUES(1,\'2026-11-27\',\'remote\',0)')
  await switchDataDomain({ run: (_names, action) => Promise.resolve(inRemoteMemory(new Map([[resolve(path), remote]]), action)), close: async () => { remote.close() } })
  expect(() => store.list()).toThrow('数据域上下文')
  expect((await runDataOperation(['todos.sqlite'], () => store.list()))[0].title).toBe('remote')
  await runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'remote two'))
  await switchDataDomain()
  expect(store.list().map(todo => todo.title)).toEqual(['local'])
})
it('drains an in-flight operation and rejects new writes while switching domains', async () => {
  const { store } = fixture()
  let finish!: () => void
  const operation = runDataOperation(['todos.sqlite'], () => new Promise<void>(resolve => { finish = resolve }))
  await Promise.resolve()
  const switching = switchDataDomain()
  await expect(runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'wrong domain'))).rejects.toThrow('切换数据域')
  finish(); await operation; await switching
  expect(store.list()).toHaveLength(1)
})
it('does not fall back to the local file when PostgreSQL is unavailable', async () => {
  const { directory, store } = fixture()
  const client = { on: vi.fn(), connect: vi.fn().mockRejectedValue(new Error('offline')), end: vi.fn().mockResolvedValue(undefined) }
  await switchDataDomain(new RemoteDomainData(directory, 'account', {}, () => client as any))
  await expect(runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'must not save'))).rejects.toThrow('未写入本地')
  await switchDataDomain()
  expect(store.list().map(todo => todo.title)).toEqual(['local'])
})
it('rejects stale renderer clients until their new domain bootstrap completes', () => {
  registerDataClient(12)
  assertDataClient(12)
  notifyDataDomainChanged()
  expect(() => assertDataClient(12)).toThrow('数据域已切换')
  registerDataClient(12)
  expect(() => assertDataClient(12)).not.toThrow()
})

it('drains direct remote setting reads before switching and never calls the local fallback', async () => {
  let finish!: (value: unknown) => void
  const readState = vi.fn(() => new Promise(resolve => { finish = resolve })), local = vi.fn()
  const close = vi.fn().mockResolvedValue(undefined)
  await switchDataDomain({ readState, run: vi.fn(), close })
  const reading = readDataState('welcome:lastWorkspace', local)
  const switching = switchDataDomain()
  await expect(readDataState('other', local)).rejects.toThrow('正在切换')
  expect(close).not.toHaveBeenCalled()
  finish({ path: '/remote' })
  expect(await reading).toEqual({ path: '/remote' })
  await switching
  expect(close).toHaveBeenCalledOnce()
  expect(local).not.toHaveBeenCalled()
})

it('reuses a connection, coalesces simultaneous reads, and fetches fresh settings after completion', async () => {
  let value = 'first'
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async () => ({ rows: [{ value_json: JSON.stringify(value) }] })) }
  const remote = new RemoteDomainData('/unused', 'alice', {}, () => client as any)
  try {
    const first = remote.readState('workspace')
    expect(remote.readState('workspace')).toBe(first)
    expect(await first).toBe('first')
    value = 'changed by another device'
    expect(await remote.readState('workspace')).toBe(value)
    expect(client.connect).toHaveBeenCalledOnce()
    expect(client.query).toHaveBeenCalledTimes(2)
    expect(client.query.mock.calls[0]).toEqual([expect.stringContaining("data->'key'->>'value'=$2"), ['alice', 'workspace']])
  } finally { await remote.close() }
  expect(client.end).toHaveBeenCalledOnce()
})

it('drops a broken connection and reconnects on the next read without returning stale or local data', async () => {
  let attempts = 0
  const factory = vi.fn(() => ({ on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async () => {
    if (++attempts === 1) throw new Error('offline')
    return { rows: [{ value_json: '"fresh"' }] }
  }) }))
  const remote = new RemoteDomainData('/unused', 'alice', {}, factory as any)
  try {
    await expect(remote.readState('workspace')).rejects.toThrow('未写入本地')
    expect(await remote.readState('workspace')).toBe('fresh')
    expect(factory).toHaveBeenCalledTimes(2)
  } finally { await remote.close() }
})

it('batches a database snapshot into one read and serves later operations from it without any round trip', async () => {
  const { directory, store } = fixture()
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async () => ({ rows: [] })) }
  const remote = new RemoteDomainData(directory, 'alice', {}, () => client as any)
  await switchDataDomain(remote)
  expect(await runDataOperation(['todos.sqlite'], () => store.list())).toEqual([])
  const first = client.query.mock.calls.map(([sql]) => sql)
  expect(first.filter(sql => sql.includes(' UNION ALL '))).toHaveLength(1)
  client.query.mockClear()
  expect(await runDataOperation(['todos.sqlite'], () => store.list())).toEqual([])
  expect(await runDataOperation(['todos.sqlite'], () => store.list())).toEqual([])
  expect(client.query).not.toHaveBeenCalled()
  expect(client.connect).toHaveBeenCalledOnce()
})

it('re-downloads after expiry or invalidation but keeps confirmed writes in memory', async () => {
  vi.useFakeTimers()
  try {
    const { directory, store } = fixture()
    const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async () => ({ rows: [] })) }
    const remote = new RemoteDomainData(directory, 'alice', {}, () => client as any)
    await switchDataDomain(remote)
    const downloads = () => client.query.mock.calls.filter(([sql]) => sql.includes(' UNION ALL ')).length
    await runDataOperation(['todos.sqlite'], () => store.list())
    await runDataOperation(['todos.sqlite'], () => store.list())
    expect(downloads()).toBe(1)
    vi.advanceTimersByTime(16_000)
    await runDataOperation(['todos.sqlite'], () => store.list())
    expect(downloads()).toBe(2)
    remote.invalidate()
    await runDataOperation(['todos.sqlite'], () => store.list())
    expect(downloads()).toBe(3)
    await runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'written'))
    const sqls = client.query.mock.calls.map(([sql]) => sql)
    expect(sqls.some(sql => sql.startsWith('DELETE FROM vessel_data.'))).toBe(false)
    expect(sqls.some(sql => sql.startsWith('INSERT INTO vessel_data.'))).toBe(true)
    await runDataOperation(['todos.sqlite'], () => store.list())
    expect(downloads()).toBe(3)
  } finally { vi.useRealTimers() }
})

it('refuses to overwrite remote rows that changed since a reused snapshot was downloaded', async () => {
  const { directory, store } = fixture()
  let remoteRows: unknown[] = []
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async (sql: string) => (sql.startsWith('SELECT data FROM vessel_data.') && !sql.includes('sequences') ? { rows: remoteRows.map(data => ({ data })) } : { rows: [] })) }
  const remote = new RemoteDomainData(directory, 'alice', {}, () => client as any)
  await switchDataDomain(remote)
  await runDataOperation(['todos.sqlite'], () => store.list())
  remoteRows = [{ id: { type: 'integer', value: '9' } }]
  await expect(runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'conflicting'))).rejects.toThrow('已被其他设备修改')
  expect(client.query.mock.calls.some(([sql]) => String(sql).startsWith('DELETE FROM vessel_data.'))).toBe(false)
  expect(client.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK')
})

it('loads bookmarks without downloading history and does not wait for a blocked business transaction', async () => {
  const { directory, store } = fixture()
  let release!: () => void
  const queries: string[] = []
  let connections = 0, blockedOnce = false
  const remote = new RemoteDomainData(directory, 'alice', {}, () => ({
    on: vi.fn(), end: vi.fn().mockResolvedValue(undefined), connect: async () => { connections++ },
    query: async (sql: string) => {
      queries.push(sql)
      if (sql === 'BEGIN' && !blockedOnce) { blockedOnce = true; await new Promise<void>(resolve => { release = resolve }) }
      return { rows: sql.includes("data->'url'") ? [{ url: 'https://example.com', title: 'bookmark', favicon: 'https://example.com/icon.svg' }] : [] }
    }
  }) as any)
  await switchDataDomain(remote)
  const busy = runDataOperation(['todos.sqlite'], () => store.list())
  while (!release) await Promise.resolve()
  try {
    expect(await remote.readBookmarks()).toEqual([{ url: 'https://example.com', title: 'bookmark', favicon: 'https://example.com/icon.svg' }])
    expect(queries.some(sql => sql.includes("data->'favicon'->>'value' AS favicon"))).toBe(true)
    expect(connections).toBe(2)
    expect(queries.some(sql => sql.includes(' UNION ALL '))).toBe(false)
  } finally { release(); await busy }
})

it('uploads only the changed row and deletes only obsolete remote positions', async () => {
  const { directory, store } = fixture()
  let rows = [1, 2, 3].map(id => JSON.parse(encodeSyncRow({ id: BigInt(id), date: '2026-11-27', title: `item ${id}`, completed: 0n })))
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async (sql: string) => ({ rows: sql.includes(' UNION ALL ') ? rows.map((data, row_key) => ({ table_index: 0, row_key, data })) : [] })) }
  const remoteForIncrementalTest = new RemoteDomainData(directory, 'alice', {}, () => client as any)
  await switchDataDomain(remoteForIncrementalTest)
  await runDataOperation(['todos.sqlite'], () => store.complete(2, true))
  const inserts = client.query.mock.calls.filter(([sql]) => sql.startsWith('INSERT INTO vessel_data.') && !sql.includes('sequences')) as unknown as [string, unknown[]][]
  expect(inserts).toHaveLength(1)
  expect(JSON.parse(inserts[0][1][1] as string)).toHaveLength(1)
  expect(inserts[0][0]).toContain('ON CONFLICT')
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE FROM'))).toBe(false)
  rows = rows.slice(0, 2)
  remoteForIncrementalTest.invalidate()
  client.query.mockClear()
  await runDataOperation(['todos.sqlite'], () => store.remove(2))
  const deletion = client.query.mock.calls.find(([sql]) => sql.startsWith('DELETE FROM')) as unknown as [string, unknown[]]
  expect(deletion[0]).toContain('row_key=ANY')
  expect(deletion[1]).toEqual(['alice', ['1']])
})

it('does not scan unrelated tables when a cached operation only reads data', async () => {
  const { directory, store } = fixture()
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async () => ({ rows: [] })) }
  const remote = new RemoteDomainData(directory, 'alice', {}, () => client as any)
  await switchDataDomain(remote)
  await runDataOperation(['todos.sqlite'], () => store.list())
  const db = (remote as any).snapshots.get('todos.sqlite').db as Database.Database
  const prepare = vi.spyOn(db, 'prepare')
  client.query.mockClear()
  for (let i = 0; i < 100; i++) await runDataOperation(['todos.sqlite'], () => store.list())
  expect(client.query).not.toHaveBeenCalled()
  expect(prepare.mock.calls.some(([sql]) => sql.includes('sqlite_master') || sql === 'SELECT * FROM "todos"')).toBe(false)
  prepare.mockRestore()
})

it('keeps confirmed writes readable without downloading again', async () => {
  const { directory, store } = fixture()
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async () => ({ rows: [] })) }
  await switchDataDomain(new RemoteDomainData(directory, 'alice', {}, () => client as any))
  await runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'confirmed'))
  client.query.mockClear()
  expect((await runDataOperation(['todos.sqlite'], () => store.list()))[0].title).toBe('confirmed')
  expect(client.query).not.toHaveBeenCalled()
})

it('lets unrelated databases load while preserving ordering for overlapping operations', async () => {
  const { directory, store } = fixture()
  const other = createDomainDatabase(join(directory, 'api_client.sqlite'))
  other.exec('CREATE TABLE items(id INTEGER PRIMARY KEY)')
  cleanups.push(() => other.close())
  let release!: () => void
  let first = true
  const remote = new RemoteDomainData(directory, 'alice', {}, () => ({
    on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined),
    query: async (sql: string) => {
      if (sql === 'BEGIN' && first) { first = false; await new Promise<void>(resolve => { release = resolve }) }
      return { rows: [] }
    }
  }) as any)
  await switchDataDomain(remote)
  const blocked = runDataOperation(['todos.sqlite'], () => store.list())
  while (!release) await Promise.resolve()
  let overlapRan = false
  try {
    expect(await runDataOperation(['api_client.sqlite'], () => other.prepare('SELECT COUNT(*) AS n FROM items').get())).toEqual({ n: 0 })
    const overlap = runDataOperation(['todos.sqlite', 'api_client.sqlite'], () => { overlapRan = true })
    await Promise.resolve()
    expect(overlapRan).toBe(false)
    release()
    await blocked
    await overlap
    expect(overlapRan).toBe(true)
  } finally { release(); await blocked }
})

it('downloads only requested tables on a cold read and expands to full data before writes', async () => {
  const { directory, path, store } = fixture()
  const local = new Database(path)
  local.exec('CREATE TABLE z_payload(id INTEGER PRIMARY KEY, body TEXT)')
  local.close()
  const payload = JSON.parse(encodeSyncRow({ id: 1n, body: 'large unrelated payload' }))
  const payloadTable = remoteTableName('todos.sqlite', 'z_payload')
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async (sql: string) => ({ rows: sql.includes(' UNION ALL ') && sql.includes(payloadTable) ? [{ table_index: 1, row_key: '0', data: payload }] : [] })) }
  const remote = new RemoteDomainData(directory, 'alice', {}, () => client as any)
  await switchDataDomain(remote)
  expect(await runDataOperation(['todos.sqlite'], () => store.list(), { readTables: { 'todos.sqlite': ['todos'] } })).toEqual([])
  const download = client.query.mock.calls.find(([sql]) => sql.includes(' UNION ALL '))![0]
  expect(download).not.toContain(payloadTable)
  client.query.mockClear()
  await runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'new'))
  expect(client.query.mock.calls.some(([sql]) => sql.includes(' UNION ALL ') && sql.includes(payloadTable))).toBe(true)
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE FROM') && sql.includes(payloadTable))).toBe(false)
  expect((remote as any).snapshots.get('todos.sqlite').db.prepare('SELECT body FROM z_payload').get()).toEqual({ body: 'large unrelated payload' })
})

it('rejects mutations in scoped reads without persisting anything', async () => {
  const { directory, store } = fixture()
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async () => ({ rows: [] })) }
  await switchDataDomain(new RemoteDomainData(directory, 'alice', {}, () => client as any))
  await expect(runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'forbidden'), { readTables: { 'todos.sqlite': ['todos'] } })).rejects.toThrow('未写入本地')
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('INSERT INTO'))).toBe(false)
})

it('rejects database work from an old network request after a domain switch', async () => {
  const { store } = fixture()
  let resume!: () => void
  const network = withDataDomainLease(async () => {
    await new Promise<void>(resolve => { resume = resolve })
    return runDataOperation(['todos.sqlite'], () => store.add('2026-11-27', 'wrong account'))
  })
  notifyDataDomainChanged()
  registerDataClient(0)
  resume()
  await expect(network).rejects.toThrow('已取消旧请求')
  expect(store.list().map(value => value.title)).toEqual(['local'])
})

it('releases the global schema lock before downloading business data', async () => {
  const { directory, store } = fixture()
  const sqls: string[] = []
  const remote = new RemoteDomainData(directory, 'alice', {}, () => ({ on: vi.fn(), connect: async () => {}, end: async () => {}, query: async (sql: string) => { sqls.push(sql); return { rows: [] } } }) as any)
  await switchDataDomain(remote)
  await runDataOperation(['todos.sqlite'], () => store.list())
  const lock = sqls.findIndex(sql => sql.includes('pg_advisory_xact_lock(736514831)'))
  const download = sqls.findIndex(sql => sql.includes(' UNION ALL '))
  expect(lock).toBeGreaterThan(-1)
  expect(sqls.indexOf('COMMIT', lock)).toBeLessThan(download)
  expect(sqls.filter(sql => sql === 'BEGIN')).toHaveLength(2)
})

it('warms startup settings in one query and serves restoration plus bookmarks without more SQL', async () => {
  const queries: string[] = []
  const transit = '[{"kind":"text","content":"hello"}]'
  const client = { on: vi.fn(), connect: async () => {}, end: async () => {}, query: async (sql: string, params?: unknown[]) => {
    queries.push(sql)
    if (sql.includes('ANY($2::text[])')) {
      const rows = [{ key: 'workspace-last', value_json: '{"path":"/remote"}' }, { key: TRANSIT_STATE_KEY, value_json: JSON.stringify(transit) }]
      return { rows: rows.filter(row => (params?.[1] as string[]).includes(row.key)) }
    }
    return { rows: sql.includes("data->'url'") ? [{ url: 'https://example.com', title: 'remote' }] : [] }
  } }
  const remote = new RemoteDomainData('/unused', 'alice', {}, () => client as any)
  try {
    await remote.warmStartup()
    expect(queries).toHaveLength(2)
    expect(await remote.readState('workspace-last')).toEqual({ path: '/remote' })
    expect(await remote.readState('welcome:lastWorkspace')).toBeNull()
    expect(await remote.readState('navigation:last-route')).toBeNull()
    expect(await remote.readState(TRANSIT_STATE_KEY)).toBe(transit)
    expect(await remote.readBookmarks()).toEqual([{ url: 'https://example.com', title: 'remote' }])
    expect(queries).toHaveLength(2)
  } finally { await remote.close() }
})

it('writes a startup setting directly without downloading a database or rewriting other settings', async () => {
  const { directory } = appStateFixture()
  const client = { on: vi.fn(), connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined), query: vi.fn(async (_sql: string, _parameters?: unknown[]) => ({ rows: [] })) }
  const remote = new RemoteDomainData(directory, 'alice', {}, () => client as any)
  try {
    await remote.writeState('navigation:last-route', '/browser')
    const sqls = client.query.mock.calls.map(([sql]) => sql)
    expect(sqls).toHaveLength(4)
    expect(sqls.some(sql => sql.includes(' UNION ALL ') || sql.startsWith('DELETE FROM'))).toBe(false)
    expect(sqls[2]).toContain('ON CONFLICT(account_id,row_key)')
    const parameters = client.query.mock.calls[2][1]
    expect(JSON.parse(parameters?.[2] as string)).toMatchObject({ device_id: { type: 'string', value: 'current-device' } })
    expect(sqls.at(-1)).toBe('COMMIT')
  } finally { await remote.close() }
})

it('hydrates saved tabs alongside older remote state missing a device ID', async () => {
  const { directory, db } = appStateFixture()
  const tabs = { files: [{ name: 'note.md', path: '/notes/note.md' }], active: '/notes/note.md', expanded: [] }
  const rows = [
    { key: 'workspace-last', value_json: '{"path":"/notes"}' },
    { key: 'workspace-tabs:notes', value_json: JSON.stringify(tabs), device_id: 'current-device' }
  ].map((row, index) => ({
    table_index: 0,
    row_key: index,
    data: encodeSyncRow({ ...row, created_at: '2026-12-01', updated_at: '2026-12-01' })
  }))
  const client = { on: vi.fn(), connect: async () => {}, end: async () => {}, query: async (sql: string) => ({ rows: sql.includes(' UNION ALL ') ? rows : [] }) }
  await switchDataDomain(new RemoteDomainData(directory, 'alice', {}, () => client as any))
  await expect(runDataOperation(['vessel.db'], () => {
    const state = db.prepare('SELECT value_json FROM app_state WHERE key=?').pluck()
    return JSON.parse(state.get('workspace-tabs:notes') as string)
  }, { readTables: { 'vessel.db': ['app_state'] } })).resolves.toEqual(tabs)
})

it('keeps clipboard history on this machine while a remote domain is active, and never sends it to the backend', async () => {
  const run = vi.fn((names: string[], action: () => unknown) => Promise.resolve(action()))
  await switchDataDomain({ run, close: async () => {} } as any)
  expect(await runDataOperation(['clipboard-history.sqlite'], () => 'local')).toBe('local')
  expect(run).not.toHaveBeenCalled()
  await runDataOperation(['clipboard-history.sqlite', 'todos.sqlite'], () => 'mixed')
  expect(run).toHaveBeenCalledWith(['todos.sqlite'], expect.any(Function), undefined)
})

it('prefetches only when asked, and ignores a failing prefetch', async () => {
  const warm = vi.fn().mockRejectedValue(new Error('offline'))
  await switchDataDomain({ run: vi.fn(), close: async () => {}, warm } as any)
  expect(warm).not.toHaveBeenCalled()
  warmDataDomain()
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(warm).toHaveBeenCalledOnce()
})
