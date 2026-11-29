import type { DbColumnInfo, DbTableInfo, DbTableRef } from "@vessel/type/connections"
import Database from "better-sqlite3"
import mysql from "mysql2/promise"
import { Client as PgClient } from "pg"

export interface RawResult {
  columns: string[]
  rows: unknown[][]
  affected?: number
}

export interface DriverConfig {
  host: string
  port: number
  user: string
  password: string
  database: string
  ssl: boolean
  filePath: string
}

export interface DbDriver {
  /** Statement that opens a transaction. */
  readonly begin: string
  run(sql: string, database?: string, params?: unknown[]): Promise<RawResult>
  listDatabases(): Promise<string[]>
  listTables(database?: string): Promise<DbTableInfo[]>
  columns(ref: DbTableRef): Promise<DbColumnInfo[]>
  quote(identifier: string): string
  qualified(ref: DbTableRef): string
  placeholder(index: number): string
  close(): Promise<void>
}

const quoteWith = (mark: string) => (identifier: string) => `${mark}${identifier.replaceAll(mark, mark + mark)}${mark}`
const str = (value: unknown) => (value === null || value === undefined ? "" : String(value))

class PgDriver implements DbDriver {
  readonly begin = "BEGIN"
  private clients = new Map<string, PgClient>()
  quote = quoteWith('"')

  constructor(private config: DriverConfig) {}

  private async client(database?: string): Promise<PgClient> {
    const name = database || this.config.database || "postgres"
    const existing = this.clients.get(name)
    if (existing) return existing
    const client = new PgClient({
      host: this.config.host, port: this.config.port, user: this.config.user, password: this.config.password, database: name,
      ssl: this.config.ssl ? { rejectUnauthorized: false } : undefined, connectionTimeoutMillis: 10000, query_timeout: 120000
    })
    client.on("error", () => this.clients.delete(name))
    await client.connect()
    this.clients.set(name, client)
    return client
  }

  async run(sql: string, database?: string, params?: unknown[]): Promise<RawResult> {
    const client = await this.client(database)
    const response = (await client.query({ text: sql, values: params, rowMode: "array" })) as unknown
    const last = (Array.isArray(response) ? response[response.length - 1] : response) as { fields?: { name: string }[]; rows: unknown[][]; rowCount: number | null }
    return last.fields?.length ? { columns: last.fields.map((field) => field.name), rows: last.rows } : { columns: [], rows: [], affected: last.rowCount ?? 0 }
  }

  async listDatabases() {
    try {
      return (await this.run("select datname from pg_database where not datistemplate order by 1", this.config.database || "postgres")).rows.map((row) => str(row[0]))
    } catch (error) {
      if (this.config.database) return [this.config.database]
      throw error
    }
  }

  async listTables(database?: string) {
    const { rows } = await this.run("select table_schema, table_name, table_type from information_schema.tables where table_schema not in ('pg_catalog','information_schema') and table_schema not like 'pg\\_toast%' order by 1, 2", database)
    return rows.map((row): DbTableInfo => ({ schema: str(row[0]), name: str(row[1]), type: str(row[2]) === "VIEW" ? "view" : "table" }))
  }

  async columns(ref: DbTableRef) {
    const { rows } = await this.run(
      `select c.column_name, c.data_type, c.is_nullable, c.column_default,
        exists (select 1 from information_schema.table_constraints tc join information_schema.key_column_usage k on k.constraint_name = tc.constraint_name and k.table_schema = tc.table_schema and k.table_name = tc.table_name
          where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema = c.table_schema and tc.table_name = c.table_name and k.column_name = c.column_name) as pk
       from information_schema.columns c where c.table_schema = $1 and c.table_name = $2 order by c.ordinal_position`,
      ref.database, [ref.schema || "public", ref.table]
    )
    return rows.map((row): DbColumnInfo => ({ name: str(row[0]), type: str(row[1]), nullable: row[2] === "YES", defaultValue: row[3] === null ? null : str(row[3]), primaryKey: row[4] === true }))
  }

  qualified(ref: DbTableRef) { return `${this.quote(ref.schema || "public")}.${this.quote(ref.table)}` }
  placeholder(index: number) { return `$${index}` }
  async close() { await Promise.allSettled([...this.clients.values()].map((client) => client.end())); this.clients.clear() }
}

const isFieldList = (fields: unknown) => Array.isArray(fields) && fields.length > 0 && fields.every((field) => field && typeof field === "object" && !Array.isArray(field) && "name" in field)

class MySqlDriver implements DbDriver {
  readonly begin = "START TRANSACTION"
  private current = ""
  quote = quoteWith("`")

  private constructor(private connection: mysql.Connection) {}

  static async open(config: DriverConfig) {
    const connection = await mysql.createConnection({
      host: config.host, port: config.port, user: config.user, password: config.password, database: config.database || undefined,
      ssl: config.ssl ? { rejectUnauthorized: false } : undefined, connectTimeout: 10000, multipleStatements: true,
      dateStrings: true, supportBigNumbers: true, bigNumberStrings: true
    })
    const driver = new MySqlDriver(connection)
    driver.current = config.database
    connection.on("error", () => {})
    return driver
  }

  async run(sql: string, database?: string, params?: unknown[]): Promise<RawResult> {
    if (database && database !== this.current) {
      await this.connection.query(`USE ${this.quote(database)}`)
      this.current = database
    }
    const [rows, fields] = (await this.connection.query({ sql, values: params, rowsAsArray: true })) as unknown as [unknown, unknown]
    let result = rows
    let resultFields = fields
    if (!isFieldList(fields) && Array.isArray(rows) && Array.isArray(fields)) {
      result = rows[rows.length - 1]
      resultFields = fields[fields.length - 1]
    }
    if (isFieldList(resultFields) && Array.isArray(result)) return { columns: (resultFields as { name: string }[]).map((field) => field.name), rows: result as unknown[][] }
    return { columns: [], rows: [], affected: (result as { affectedRows?: number } | undefined)?.affectedRows ?? 0 }
  }

  async listDatabases() { return (await this.run("show databases")).rows.map((row) => str(row[0])) }

  async listTables(database?: string) {
    const { rows } = await this.run("select table_name, table_type from information_schema.tables where table_schema = ? order by table_name", undefined, [database || this.current])
    return rows.map((row): DbTableInfo => ({ name: str(row[0]), type: str(row[1]) === "VIEW" ? "view" : "table" }))
  }

  async columns(ref: DbTableRef) {
    const { rows } = await this.run("select column_name, column_type, is_nullable, column_default, column_key from information_schema.columns where table_schema = ? and table_name = ? order by ordinal_position", undefined, [ref.database || this.current, ref.table])
    return rows.map((row): DbColumnInfo => ({ name: str(row[0]), type: str(row[1]), nullable: row[2] === "YES", defaultValue: row[3] === null ? null : str(row[3]), primaryKey: row[4] === "PRI" }))
  }

  qualified(ref: DbTableRef) { return `${ref.database ? `${this.quote(ref.database)}.` : ""}${this.quote(ref.table)}` }
  placeholder() { return "?" }
  async close() { await this.connection.end().catch(() => {}) }
}

class SqliteDriver implements DbDriver {
  readonly begin = "BEGIN"
  quote = quoteWith('"')
  private db: Database.Database

  constructor(config: DriverConfig) { this.db = new Database(config.filePath, { fileMustExist: true }) }

  async run(sql: string, _database?: string, params: unknown[] = []): Promise<RawResult> {
    let statement: Database.Statement
    try { statement = this.db.prepare(sql) } catch (error) {
      if (/more than one statement/i.test(String((error as Error).message))) { this.db.exec(sql); return { columns: [], rows: [], affected: 0 } }
      throw error
    }
    if (statement.reader) return { columns: statement.columns().map((column) => column.name), rows: statement.raw().all(...params) as unknown[][] }
    return { columns: [], rows: [], affected: statement.run(...params).changes }
  }

  async listDatabases() { return ["main"] }

  async listTables() {
    const { rows } = await this.run("select name, type from sqlite_master where type in ('table','view') and name not like 'sqlite_%' order by name")
    return rows.map((row): DbTableInfo => ({ name: str(row[0]), type: str(row[1]) === "view" ? "view" : "table" }))
  }

  async columns(ref: DbTableRef) {
    const { rows } = await this.run(`pragma table_info(${this.quote(ref.table)})`)
    return rows.map((row): DbColumnInfo => ({ name: str(row[1]), type: str(row[2]), nullable: row[3] === 0, defaultValue: row[4] === null ? null : str(row[4]), primaryKey: Number(row[5]) > 0 }))
  }

  qualified(ref: DbTableRef) { return this.quote(ref.table) }
  placeholder() { return "?" }
  async close() { this.db.close() }
}

/** Opens a driver for the given type; connectivity is verified before returning. */
export async function openDriver(type: "postgresql" | "mysql" | "sqlite", config: DriverConfig): Promise<DbDriver> {
  const driver = type === "mysql" ? await MySqlDriver.open(config) : type === "sqlite" ? new SqliteDriver(config) : new PgDriver(config)
  try {
    await driver.run("select 1")
  } catch (error) {
    await driver.close()
    throw error
  }
  return driver
}
