import type { DbConnectionInput, DbConnectionRecord, DbConnectOptions, DbQueryResult, DbTableInfo, DbTablePage, DbTableRef, DbColumnInfo } from "@vessel/type/connections"
import { openDriver, type DbDriver, type DriverConfig, type RawResult } from "./db-drivers"
import type { SshService, SshTunnel } from "./ssh-service"
import type { ConnectionStore } from "./store"

const MAX_ROWS = 1000
const MAX_KEYS = 500

interface Session {
  record: DbConnectionRecord
  driver: DbDriver
  tunnel?: SshTunnel
}

/** Converts driver values into structured-clone-safe cells. */
function cell(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value === "bigint") return value.toString()
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (value instanceof Uint8Array) return `0x${Buffer.from(value).toString("hex")}`
  if (typeof value === "object") return JSON.stringify(value)
  return value
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Database sessions (PostgreSQL, MySQL/MariaDB, SQLite), optionally reached through an SSH tunnel. */
export class DbService {
  private sessions = new Map<string, Session>()

  constructor(private store: ConnectionStore, private ssh: SshService) {}

  private session(id: string): Session {
    const session = this.sessions.get(id)
    if (!session) throw new Error("数据库连接已断开，请重新连接")
    return session
  }

  private async open(record: DbConnectionRecord, options: DbConnectOptions): Promise<{ driver: DbDriver; tunnel?: SshTunnel }> {
    const password = options.secret ?? this.store.secret(record.id) ?? ""
    const config: DriverConfig = { host: record.host, port: record.port, user: record.username, password, database: record.database, ssl: record.ssl, filePath: record.filePath }
    let tunnel: SshTunnel | undefined
    try {
      if (record.type !== "sqlite" && record.sshId) {
        tunnel = await this.ssh.openTunnel(record.sshId, record.host, record.port, options.sshSecret)
        config.host = "127.0.0.1"
        config.port = tunnel.port
      }
      return { driver: await openDriver(record.type, config), tunnel }
    } catch (error) {
      tunnel?.close()
      throw error
    }
  }

  /** Verifies a (possibly unsaved) connection without keeping it open. */
  async test(input: DbConnectionInput, options: DbConnectOptions): Promise<void> {
    const saved = input.id ? this.store.getDb(input.id) : undefined
    const record: DbConnectionRecord = {
      id: saved?.id ?? "test", name: input.name, type: input.type, host: input.host?.trim() ?? "", port: input.port ?? 0, database: input.database?.trim() ?? "",
      username: input.username?.trim() ?? "", filePath: input.filePath ?? "", ssl: input.ssl === true, sshId: input.sshId ?? "", secretSaved: false, createdAt: 0
    }
    const { driver, tunnel } = await this.open(record, { ...options, secret: options.secret ?? input.secret })
    await driver.close()
    tunnel?.close()
  }

  async connect(id: string, options: DbConnectOptions): Promise<{ sessionId: string; database: string }> {
    const record = this.store.getDb(id)
    if (!record) throw new Error("数据库连接不存在")
    const { driver, tunnel } = await this.open(record, options)
    const sessionId = `dbs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    this.sessions.set(sessionId, { record, driver, tunnel })
    return { sessionId, database: record.database }
  }

  async disconnect(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return
    this.sessions.delete(sessionId)
    await session.driver.close().catch(() => {})
    session.tunnel?.close()
  }

  listDatabases(sessionId: string): Promise<string[]> { return this.session(sessionId).driver.listDatabases() }
  listTables(sessionId: string, database?: string): Promise<DbTableInfo[]> { return this.session(sessionId).driver.listTables(database) }
  columns(sessionId: string, ref: DbTableRef): Promise<DbColumnInfo[]> { return this.session(sessionId).driver.columns(ref) }

  private shape(raw: RawResult, started: number): DbQueryResult {
    return {
      columns: raw.columns.map((name) => ({ name })),
      rows: raw.rows.slice(0, MAX_ROWS).map((row) => row.map(cell)),
      rowCount: raw.rows.length,
      affectedRows: raw.affected,
      durationMs: Date.now() - started,
      truncated: raw.rows.length > MAX_ROWS
    }
  }

  async query(sessionId: string, sql: string, database?: string): Promise<DbQueryResult> {
    if (typeof sql !== "string" || !sql.trim()) throw new Error("请输入 SQL 语句")
    const started = Date.now()
    try {
      return this.shape(await this.session(sessionId).driver.run(sql, database), started)
    } catch (error) {
      throw new Error(errorMessage(error))
    }
  }

  async tablePage(sessionId: string, ref: DbTableRef, limit: number, offset: number): Promise<DbTablePage> {
    const { driver } = this.session(sessionId)
    const size = Math.max(1, Math.min(Math.floor(limit) || 200, 1000))
    const skip = Math.max(0, Math.floor(offset) || 0)
    const columns = await driver.columns(ref)
    const primaryKeys = columns.filter((column) => column.primaryKey).map((column) => column.name)
    const order = primaryKeys.length ? ` order by ${primaryKeys.map((name) => driver.quote(name)).join(", ")}` : ""
    const started = Date.now()
    const raw = await driver.run(`select * from ${driver.qualified(ref)}${order} limit ${size + 1} offset ${skip}`, ref.database)
    const hasMore = raw.rows.length > size
    return { ...this.shape({ ...raw, rows: raw.rows.slice(0, size) }, started), hasMore, primaryKeys }
  }

  private async keyed(sessionId: string, ref: DbTableRef, keyColumns: string[]) {
    const { driver } = this.session(sessionId)
    const known = new Set((await driver.columns(ref)).filter((column) => column.primaryKey).map((column) => column.name))
    if (!keyColumns.length || !keyColumns.every((name) => known.has(name))) throw new Error("该表没有主键，无法按行修改或删除，请使用 SQL 语句")
    return driver
  }

  private async transact(driver: DbDriver, database: string | undefined, work: () => Promise<number>): Promise<number> {
    await driver.run(driver.begin, database)
    try {
      const affected = await work()
      await driver.run("COMMIT", database)
      return affected
    } catch (error) {
      await driver.run("ROLLBACK", database).catch(() => {})
      throw new Error(errorMessage(error))
    }
  }

  /** Deletes rows identified by primary key values, atomically. */
  async deleteRows(sessionId: string, ref: DbTableRef, keyColumns: string[], keys: unknown[][]): Promise<number> {
    if (!keys.length || keys.length > MAX_KEYS) throw new Error(`一次最多删除 ${MAX_KEYS} 行`)
    const driver = await this.keyed(sessionId, ref, keyColumns)
    const where = keyColumns.map((name, index) => `${driver.quote(name)} = ${driver.placeholder(index + 1)}`).join(" and ")
    const sql = `delete from ${driver.qualified(ref)} where ${where}`
    return this.transact(driver, ref.database, async () => {
      let affected = 0
      for (const key of keys) affected += (await driver.run(sql, ref.database, key)).affected ?? 0
      return affected
    })
  }

  /** Updates one row identified by its primary key. */
  async updateRow(sessionId: string, ref: DbTableRef, keyColumns: string[], key: unknown[], changes: Record<string, unknown>): Promise<number> {
    const driver = await this.keyed(sessionId, ref, keyColumns)
    const known = new Set((await driver.columns(ref)).map((column) => column.name))
    const names = Object.keys(changes)
    if (!names.length || !names.every((name) => known.has(name))) throw new Error("没有可保存的修改")
    const sets = names.map((name, index) => `${driver.quote(name)} = ${driver.placeholder(index + 1)}`).join(", ")
    const where = keyColumns.map((name, index) => `${driver.quote(name)} = ${driver.placeholder(names.length + index + 1)}`).join(" and ")
    const result = await driver.run(`update ${driver.qualified(ref)} set ${sets} where ${where}`, ref.database, [...names.map((name) => changes[name]), ...key])
    return result.affected ?? 0
  }

  async dispose(): Promise<void> {
    await Promise.allSettled([...this.sessions.keys()].map((id) => this.disconnect(id)))
  }
}
