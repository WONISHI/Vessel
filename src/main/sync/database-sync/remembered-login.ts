import { readFile, writeFile, rename, unlink } from 'node:fs/promises'
import type { DatabaseDomain, DatabaseSyncConfig } from '@vessel/type/database-sync'
import { validateDatabaseSyncConfig } from './config'
export type RememberedLogin = { name: string; password: string; domain: DatabaseDomain; config?: DatabaseSyncConfig }
export interface LoginCodec {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
  getSelectedStorageBackend?(): string
}
/** OS-protected login state is kept in the main process and is never sent to the renderer. */
export class RememberedLoginStore {
  constructor(private path: string, private codec: LoginCodec) {}
  private available() { return this.codec.isEncryptionAvailable() && this.codec.getSelectedStorageBackend?.() !== 'basic_text' }
  async read(): Promise<RememberedLogin | undefined> {
    if (!this.available()) return
    try {
      const encrypted = await readFile(this.path)
      if (encrypted.length > 32768) return
      const value = JSON.parse(this.codec.decryptString(encrypted)) as RememberedLogin
      if (!['system', 'user'].includes(value.domain) || typeof value.name !== 'string' || !value.name || typeof value.password !== 'string' || value.password.length < 8) return
      if (value.domain === 'user') value.config = validateDatabaseSyncConfig(value.config)
      return value
    } catch { return undefined }
  }
  async save(value: RememberedLogin) {
    if (!this.available()) return
    const temporary = this.path + '.tmp'
    await writeFile(temporary, this.codec.encryptString(JSON.stringify(value)), { mode: 0o600 })
    await rename(temporary, this.path)
  }
  async clear() { await unlink(this.path).catch(error => { if (error.code !== 'ENOENT') throw error }) }
}
