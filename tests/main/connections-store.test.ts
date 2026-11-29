import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const available = vi.hoisted(() => ({ value: true }))
vi.mock("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => available.value,
    encryptString: (text: string) => Buffer.from(`enc:${text}`),
    decryptString: (buffer: Buffer) => buffer.toString().replace(/^enc:/, "")
  }
}))
import { ConnectionStore } from "@main/modules/connections/store"

let dir = ""
let file = ""
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "vessel-conn-")); file = join(dir, "connections.json"); available.value = true })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const ssh = { name: "", host: "example.com", port: 22, username: "root", authType: "password" as const, secret: "hunter2", saveSecret: true }

it("stores secrets encrypted, never in the record, and keeps them when editing without a new secret", () => {
  const store = new ConnectionStore(file)
  const [record] = store.saveSsh(ssh)
  expect(record).toMatchObject({ name: "root@example.com", secretSaved: true })
  expect(JSON.stringify(record)).not.toContain("hunter2")
  expect(readFileSync(file, "utf-8")).not.toContain("hunter2")
  expect(store.secret(record.id)).toBe("hunter2")
  store.saveSsh({ ...ssh, id: record.id, secret: undefined, name: "renamed" })
  expect(store.getSsh(record.id)).toMatchObject({ name: "renamed", secretSaved: true })
  expect(store.secret(record.id)).toBe("hunter2")
  store.saveSsh({ ...ssh, id: record.id, secret: undefined, saveSecret: false })
  expect(store.getSsh(record.id)?.secretSaved).toBe(false)
  expect(store.secret(record.id)).toBeUndefined()
})

it("refuses to save a secret when the keychain is unavailable and validates required fields", () => {
  available.value = false
  const store = new ConnectionStore(file)
  expect(() => store.saveSsh(ssh)).toThrow("系统钥匙串不可用")
  expect(() => store.saveSsh({ ...ssh, host: " ", saveSecret: false })).toThrow("主机地址")
  expect(() => store.saveSsh({ ...ssh, authType: "privateKey", saveSecret: false })).toThrow("私钥文件")
  expect(() => store.saveDb({ name: "", type: "sqlite" })).toThrow("SQLite")
  expect(() => store.saveDb({ name: "", type: "mysql", host: "" })).toThrow("主机地址")
})

it("persists across instances and detaches database tunnels when an SSH connection is deleted", () => {
  const store = new ConnectionStore(file)
  const [sshRecord] = store.saveSsh({ ...ssh, saveSecret: false })
  const [db] = store.saveDb({ name: "", type: "postgresql", host: "db.internal", sshId: sshRecord.id, secret: "pw", saveSecret: true })
  expect(db).toMatchObject({ port: 5432, sshId: sshRecord.id, secretSaved: true, name: "db.internal" })
  expect(new ConnectionStore(file).listDb()).toHaveLength(1)
  store.deleteSsh(sshRecord.id)
  expect(store.getDb(db.id)?.sshId).toBe("")
  store.deleteDb(db.id)
  expect(store.secret(db.id)).toBeUndefined()
})

it("trusts a host key on first use and rejects a changed key until it is reset", () => {
  const store = new ConnectionStore(file)
  expect(store.verifyHostKey("h", 22, "aa")).toBe(true)
  expect(store.verifyHostKey("h", 22, "aa")).toBe(true)
  expect(store.verifyHostKey("h", 22, "bb")).toBe(false)
  store.forgetHost("h", 22)
  expect(store.verifyHostKey("h", 22, "bb")).toBe(true)
})
