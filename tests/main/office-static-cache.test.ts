import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import { isLocalOfficeServiceWorker, LOCAL_OFFICE_SERVICE_WORKER } from '@main/office/local-service-worker'
const require = createRequire(import.meta.url)
const { isDisposableOfficeCache } = require('../../scripts/clean-office-cache.cjs')
function field(tag: number, text: string | Buffer) { const data = Buffer.from(text); return Buffer.concat([Buffer.from([tag * 8 + 2, data.length]), data]) }
const index = (names: string[]) => Buffer.concat([...names.map(name => field(1, field(1, name))), field(2, 'http://127.0.0.1:45678/')])
it('recognizes only the bundled Office worker URL', () => {
  expect(isLocalOfficeServiceWorker('/office/v9.3.0.24-1/document_editor_service_worker.js')).toBe(true)
  expect(isLocalOfficeServiceWorker('/service-worker.js')).toBe(false)
})
it('removes static Office caches but keeps document and website caches; never caches fetches', async () => {
  const handlers: Record<string, (event: unknown) => void> = {}
  const remove = vi.fn(async () => true)
  runInNewContext(LOCAL_OFFICE_SERVICE_WORKER, { self: { addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler }, clients: { claim: async () => {} } }, caches: { keys: async () => ['document_editor_static_v1', 'document_editor_dynamic_v1', 'website-data'], delete: remove } })
  let work: Promise<unknown> = Promise.resolve()
  handlers.activate({ waitUntil: (value: Promise<unknown>) => { work = value } })
  await work
  expect(remove).toHaveBeenCalledExactlyOnceWith('document_editor_static_v1')
  expect(handlers.fetch).toBeUndefined()
})
it('offline cleanup rejects mixed, dynamic, foreign-origin and corrupted cache indexes', () => {
  expect(isDisposableOfficeCache(index(['document_editor_static_v1']))).toBe(true)
  expect(isDisposableOfficeCache(index(['document_editor_static_v1', 'document_editor_dynamic_v1']))).toBe(false)
  expect(isDisposableOfficeCache(index(['other-cache']))).toBe(false)
  expect(isDisposableOfficeCache(Buffer.from([10, 200]))).toBe(false)
  expect(isDisposableOfficeCache(Buffer.concat([field(1, field(1, 'document_editor_static_v1')), field(2, 'https://example.com/')]))).toBe(false)
})
