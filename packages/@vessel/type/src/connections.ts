export type SshAuthType = "password" | "privateKey"

export interface SshConnectionRecord {
  id: string
  name: string
  host: string
  port: number
  username: string
  authType: SshAuthType
  /** Path of a private key file on this machine (privateKey auth). */
  privateKeyPath: string
  /** True when a password/passphrase is stored (encrypted with the system keychain). */
  secretSaved: boolean
  createdAt: number
}

export interface SshConnectionInput {
  id?: string
  name: string
  host: string
  port: number
  username: string
  authType: SshAuthType
  privateKeyPath?: string
  /** Password (password auth) or passphrase (private key auth). Stored encrypted only when `saveSecret` is true. */
  secret?: string
  saveSecret?: boolean
}

export interface SshSecretOverride {
  secret?: string
}

export type DbType = "postgresql" | "mysql" | "sqlite"

export interface DbConnectionRecord {
  id: string
  name: string
  type: DbType
  host: string
  port: number
  database: string
  username: string
  /** Database file (sqlite). */
  filePath: string
  ssl: boolean
  /** Saved SSH connection used as a tunnel to reach the database. */
  sshId: string
  secretSaved: boolean
  createdAt: number
}

export interface DbConnectionInput {
  id?: string
  name: string
  type: DbType
  host?: string
  port?: number
  database?: string
  username?: string
  filePath?: string
  ssl?: boolean
  sshId?: string
  secret?: string
  saveSecret?: boolean
}

export interface DbConnectOptions {
  /** Database password when none is saved. */
  secret?: string
  /** SSH password/passphrase when none is saved. */
  sshSecret?: string
}

export interface DbColumn {
  name: string
}

export interface DbQueryResult {
  columns: DbColumn[]
  rows: unknown[][]
  /** Rows returned (before truncation). */
  rowCount: number
  /** Rows changed by INSERT/UPDATE/DELETE. */
  affectedRows?: number
  durationMs: number
  truncated: boolean
}

export interface DbTableInfo {
  schema?: string
  name: string
  type: "table" | "view"
}

export interface DbColumnInfo {
  name: string
  type: string
  nullable: boolean
  primaryKey: boolean
  defaultValue?: string | null
}

export interface DbTableRef {
  database?: string
  schema?: string
  table: string
}

export interface DbTablePage extends DbQueryResult {
  hasMore: boolean
  primaryKeys: string[]
}

export interface SshDataEvent {
  sessionId: string
  data: string
}

export interface SshCloseEvent {
  sessionId: string
  reason?: string
}
