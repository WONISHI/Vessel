import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RememberedLoginStore } from '@main/sync/database-sync/remembered-login'
const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
function fixture(available = true, backend = 'keychain') {
  const dir = mkdtempSync(join(tmpdir(), 'vessel-remember-login-')); dirs.push(dir)
  const path = join(dir, 'session.enc')
  const codec = { isEncryptionAvailable: () => available, getSelectedStorageBackend: () => backend,
    encryptString: (value: string) => Buffer.from(value).map(byte => byte ^ 0x55),
    decryptString: (value: Buffer) => Buffer.from(value).map(byte => byte ^ 0x55).toString() }
  return { path, store: new RememberedLoginStore(path, codec) }
}
it('persists only encoded data and restores a login; logout removes it', async () => {
  const { path, store } = fixture()
  const login = { domain: 'system' as const, name: 'alice', password: 'password-for-test' }
  await store.save(login)
  expect(readFileSync(path).toString()).not.toContain(login.password)
  expect(await store.read()).toEqual(login)
  await store.clear()
  expect(await store.read()).toBeUndefined()
})
it.each([[false, 'keychain'], [true, 'basic_text']])('does not save when secure encryption is unavailable', async (available, backend) => {
  const { store } = fixture(available as boolean, backend as string)
  await store.save({ domain: 'system', name: 'alice', password: 'password-for-test' })
  expect(await store.read()).toBeUndefined()
})
