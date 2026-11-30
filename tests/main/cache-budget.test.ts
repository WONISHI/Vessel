import { afterEach, expect, it, vi } from 'vitest'
const { handlers, quit, appendSwitch, contents, idle, target } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => void>(), quit: vi.fn(), appendSwitch: vi.fn(), contents: vi.fn(() => []), idle: vi.fn(() => 0),
  target: { storagePath: null as string | null, getCacheSize: vi.fn(async () => 0), clearCache: vi.fn(async () => {}), clearCodeCaches: vi.fn(async () => {}) }
}))
vi.mock('electron', () => ({
  app: { commandLine: { appendSwitch }, whenReady: async () => {}, quit,
    on: (event: string, callback: (...args: any[]) => void) => handlers.set(event, callback) },
  powerMonitor: { getSystemIdleTime: idle }, session: { defaultSession: target }, webContents: { getAllWebContents: contents }
}))
import { trimSessionCaches, HTTP_CACHE_BUDGET, CACHE_POLL_INTERVAL, installCacheBudgets, codeCacheExceedsBudget } from '@main/cache-budget'
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.clearAllMocks(); target.storagePath = null; idle.mockReturnValue(0) })
it('trims only oversized HTTP and code caches', async () => {
  const cache = { storagePath: '/profile', getCacheSize: vi.fn(async () => HTTP_CACHE_BUDGET + 1), clearCache: vi.fn(async () => {}), clearCodeCaches: vi.fn(async () => {}) }
  await trimSessionCaches(cache, async () => true)
  expect(cache.clearCache).toHaveBeenCalledOnce()
  expect(cache.clearCodeCaches).toHaveBeenCalledWith({})
})
it('skips startup/active use and never prevents or reissues quit, even with maintenance in flight', async () => {
  vi.useFakeTimers()
  installCacheBudgets()
  await vi.advanceTimersByTimeAsync(0)
  expect(appendSwitch).toHaveBeenCalledWith('disk-cache-size', String(HTTP_CACHE_BUDGET))
  expect(contents).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(CACHE_POLL_INTERVAL)
  expect(contents).not.toHaveBeenCalled()
  let finish!: (bytes: number) => void
  target.storagePath = '/profile'
  target.getCacheSize.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  idle.mockReturnValue(120)
  await vi.advanceTimersByTimeAsync(CACHE_POLL_INTERVAL)
  expect(target.getCacheSize).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(CACHE_POLL_INTERVAL)
  expect(target.getCacheSize).toHaveBeenCalledOnce()
  const event = { preventDefault: vi.fn() }
  handlers.get('before-quit')!(event)
  expect(event.preventDefault).not.toHaveBeenCalled()
  expect(quit).not.toHaveBeenCalled()
  finish(HTTP_CACHE_BUDGET + 1)
  await vi.advanceTimersByTimeAsync(0)
  expect(target.clearCache).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(CACHE_POLL_INTERVAL * 2)
  expect(target.getCacheSize).toHaveBeenCalledOnce()
})
it('stops between clearing HTTP cache and scanning code if the user returns', async () => {
  let active = false
  const scan = vi.fn(async () => true)
  const cache = { storagePath: '/profile', getCacheSize: async () => HTTP_CACHE_BUDGET + 1, clearCache: async () => { active = true }, clearCodeCaches: vi.fn(async () => {}) }
  await trimSessionCaches(cache, scan, () => !active)
  expect(scan).not.toHaveBeenCalled()
  expect(cache.clearCodeCaches).not.toHaveBeenCalled()
})
it('preserves small caches and skips private sessions', async () => {
  const cache = { storagePath: null as string | null, getCacheSize: vi.fn(async () => 100), clearCache: vi.fn(async () => {}), clearCodeCaches: vi.fn(async () => {}) }
  await trimSessionCaches(cache, async () => true)
  expect(cache.getCacheSize).not.toHaveBeenCalled()
  cache.storagePath = '/profile'
  await trimSessionCaches(cache, async () => false)
  expect(cache.clearCache).not.toHaveBeenCalled()
  expect(cache.clearCodeCaches).not.toHaveBeenCalled()
})
it('streams code-cache sizes without following links and respects cancellation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vessel-cache-'))
  try {
    await writeFile(join(directory, 'entry'), Buffer.alloc(20))
    await symlink(directory, join(directory, 'link'))
    expect(await codeCacheExceedsBudget(directory, () => true, 10)).toBe(true)
    expect(await codeCacheExceedsBudget(directory, () => true, 30)).toBe(false)
    expect(await codeCacheExceedsBudget(directory, () => false, 10)).toBe(false)
  } finally { await rm(directory, { recursive: true, force: true }) }
})
