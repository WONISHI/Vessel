import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({ directory: '' }))
vi.mock('electron', () => ({ app: { getPath: () => mock.directory, once: vi.fn(), getVersion: () => '1' }, safeStorage: { isEncryptionAvailable: () => true } }))
it('defaults to 100%, persists 80%, and rejects invalid zoom factors', async () => {
  mock.directory = await mkdtemp(join(tmpdir(), 'vessel-default-zoom-'))
  try {
    const { registerSettings } = await import('@main/settings/settings')
    const handlers = new Map<string, (...args: any[]) => any>()
    registerSettings({ ipc: { handle: (name: string, handler: (...args: any[]) => any) => handlers.set(name, handler) }, once: vi.fn(), send: vi.fn() } as any)
    const current = handlers.get('settings:get')!()
    expect(current.browserDefaultZoom).toBe(1)
    await expect(handlers.get('settings:save')!(null, { ...current, browserDefaultZoom: 0.8 })).resolves.toMatchObject({ browserDefaultZoom: 0.8 })
    expect(JSON.parse(await readFile(join(mock.directory, 'settings.json'), 'utf8')).settings.browserDefaultZoom).toBe(0.8)
    for (const invalid of [0, 0.4, 2.1, NaN, Infinity, '80%']) {
      await expect(handlers.get('settings:save')!(null, { ...current, browserDefaultZoom: invalid })).rejects.toThrow('浏览器默认缩放')
    }
  } finally { await rm(mock.directory, { recursive: true, force: true }) }
})
