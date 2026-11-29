import type { DbConnectionInput, DbConnectionRecord, SshConnectionInput, SshConnectionRecord } from "@vessel/type/connections"
import { safeStorage } from "electron"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

interface StoreData {
  ssh: SshConnectionRecord[]
  db: DbConnectionRecord[]
  /** Encrypted secrets (base64) keyed by connection id. */
  secrets: Record<string, string>
  /** Trusted SSH host key fingerprints keyed by `host:port`. */
  knownHosts: Record<string, string>
}

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const clampPort = (value: unknown, fallback: number) => (Number.isInteger(value) && (value as number) > 0 && (value as number) < 65536 ? (value as number) : fallback)
const text = (value: unknown, max = 512) => (typeof value === "string" ? value.trim().slice(0, max) : "")

/** Persists SSH/database connections; passwords are encrypted with the system keychain and never leave the main process. */
export class ConnectionStore {
  private data: StoreData = { ssh: [], db: [], secrets: {}, knownHosts: {} }

  constructor(private path: string) {
    try {
      const parsed = JSON.parse(readFileSync(path, "utf-8")) as Partial<StoreData>
      this.data = { ssh: parsed.ssh ?? [], db: parsed.db ?? [], secrets: parsed.secrets ?? {}, knownHosts: parsed.knownHosts ?? {} }
    } catch { /* First run or unreadable file starts empty. */ }
  }

  private save() {
    mkdirSync(dirname(this.path), { recursive: true })
    const temp = `${this.path}.tmp`
    writeFileSync(temp, JSON.stringify(this.data, null, 2), { mode: 0o600 })
    renameSync(temp, this.path)
  }

  private storeSecret(id: string, secret: string | undefined, save: boolean | undefined): boolean {
    if (!save || !secret) {
      delete this.data.secrets[id]
      return false
    }
    if (!safeStorage.isEncryptionAvailable()) throw new Error("系统钥匙串不可用，无法保存密码。请取消勾选“保存密码”，改为每次连接时输入。")
    this.data.secrets[id] = safeStorage.encryptString(secret).toString("base64")
    return true
  }

  /** Decrypts a stored secret; returns undefined when none is saved. */
  secret(id: string): string | undefined {
    const stored = this.data.secrets[id]
    if (!stored) return undefined
    try { return safeStorage.decryptString(Buffer.from(stored, "base64")) } catch { return undefined }
  }

  listSsh() { return this.data.ssh }
  getSsh(id: string) { return this.data.ssh.find((item) => item.id === id) }

  saveSsh(input: SshConnectionInput): SshConnectionRecord[] {
    const existing = input.id ? this.getSsh(input.id) : undefined
    const host = text(input.host, 255)
    const username = text(input.username, 128)
    if (!host) throw new Error("请填写主机地址")
    if (!username) throw new Error("请填写用户名")
    const authType = input.authType === "privateKey" ? "privateKey" : "password"
    const id = existing?.id ?? newId("ssh")
    const keepSecret = !!existing?.secretSaved && input.secret === undefined && input.saveSecret !== false
    const secretSaved = keepSecret || this.storeSecret(id, input.secret, input.saveSecret)
    const record: SshConnectionRecord = {
      id, name: text(input.name, 80) || `${username}@${host}`, host, port: clampPort(input.port, 22), username, authType,
      privateKeyPath: authType === "privateKey" ? text(input.privateKeyPath, 1024) : "", secretSaved, createdAt: existing?.createdAt ?? Date.now()
    }
    if (authType === "privateKey" && !record.privateKeyPath) throw new Error("请选择私钥文件")
    this.data.ssh = existing ? this.data.ssh.map((item) => (item.id === id ? record : item)) : [...this.data.ssh, record]
    this.save()
    return this.data.ssh
  }

  deleteSsh(id: string): SshConnectionRecord[] {
    this.data.ssh = this.data.ssh.filter((item) => item.id !== id)
    delete this.data.secrets[id]
    this.data.db = this.data.db.map((item) => (item.sshId === id ? { ...item, sshId: "" } : item))
    this.save()
    return this.data.ssh
  }

  listDb() { return this.data.db }
  getDb(id: string) { return this.data.db.find((item) => item.id === id) }

  saveDb(input: DbConnectionInput): DbConnectionRecord[] {
    const existing = input.id ? this.getDb(input.id) : undefined
    const type = input.type === "mysql" || input.type === "sqlite" ? input.type : "postgresql"
    const id = existing?.id ?? newId("db")
    const sqlite = type === "sqlite"
    const host = sqlite ? "" : text(input.host, 255)
    const filePath = sqlite ? text(input.filePath, 1024) : ""
    if (sqlite && !filePath) throw new Error("请选择 SQLite 数据库文件")
    if (!sqlite && !host) throw new Error("请填写主机地址")
    const keepSecret = !!existing?.secretSaved && input.secret === undefined && input.saveSecret !== false
    const secretSaved = sqlite ? false : keepSecret || this.storeSecret(id, input.secret, input.saveSecret)
    const record: DbConnectionRecord = {
      id, name: text(input.name, 80) || (sqlite ? filePath.split(/[\\/]/).pop() || "SQLite" : host), type, host,
      port: sqlite ? 0 : clampPort(input.port, type === "mysql" ? 3306 : 5432),
      database: sqlite ? "" : text(input.database, 128), username: sqlite ? "" : text(input.username, 128), filePath,
      ssl: !sqlite && input.ssl === true, sshId: sqlite ? "" : text(input.sshId, 64), secretSaved, createdAt: existing?.createdAt ?? Date.now()
    }
    this.data.db = existing ? this.data.db.map((item) => (item.id === id ? record : item)) : [...this.data.db, record]
    this.save()
    return this.data.db
  }

  deleteDb(id: string): DbConnectionRecord[] {
    this.data.db = this.data.db.filter((item) => item.id !== id)
    delete this.data.secrets[id]
    this.save()
    return this.data.db
  }

  /** Trust-on-first-use host key check; throws when a known host presents a different key. */
  verifyHostKey(host: string, port: number, fingerprint: string): boolean {
    const key = `${host}:${port}`
    const known = this.data.knownHosts[key]
    if (!known) {
      this.data.knownHosts[key] = fingerprint
      this.save()
      return true
    }
    return known === fingerprint
  }

  forgetHost(host: string, port: number) {
    delete this.data.knownHosts[`${host}:${port}`]
    this.save()
  }
}
