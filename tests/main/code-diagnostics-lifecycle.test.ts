import { afterEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ instances: [] as any[] }))
vi.mock('node:worker_threads', () => ({ Worker: class {
  listeners = new Map<string, (...args: any[]) => void>()
  postMessage = vi.fn()
  terminate = vi.fn().mockResolvedValue(0)
  unref = vi.fn()
  constructor() { mocks.instances.push(this) }
  on(name: string, callback: (...args: any[]) => void) { this.listeners.set(name, callback); return this }
  emit(name: string, value?: any) { this.listeners.get(name)?.(value) }
} }))
import { getCodeDiagnostics, getProjectDiagnostics, getProjectLanguage, getCodeDiagnosticsState, disposeCodeDiagnostics, releaseIdleCodeDiagnostics } from '@main/diagnostics/code-diagnostics'
afterEach(() => { disposeCodeDiagnostics(); mocks.instances.length = 0; vi.useRealTimers() })
it('coalesces queued versions and releases the worker after 60 idle seconds', async () => {
  vi.useFakeTimers()
  const first = getCodeDiagnostics('/a.ts', 'first')
  const old = getCodeDiagnostics('/a.ts', 'old').catch(error => error.message)
  const latest = getCodeDiagnostics('/a.ts', 'latest')
  expect(await old).toContain('替代')
  const worker = mocks.instances[0]
  expect(worker.postMessage).toHaveBeenCalledTimes(1)
  worker.emit('message', { id: worker.postMessage.mock.calls[0][0].id, diagnostics: [] })
  await first
  expect(worker.postMessage.mock.calls[1][0].content).toBe('latest')
  worker.emit('message', { id: worker.postMessage.mock.calls[1][0].id, diagnostics: [], memory: { heapUsed: 1234 } })
  await latest
  expect(getCodeDiagnosticsState()).toMatchObject({ running: true, pending: 0, queued: 0, heapUsed: 1234 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(getCodeDiagnosticsState()).toMatchObject({ running: false, pending: 0, queued: 0 })
})
it('ignores exit events from an old worker after a new worker starts', async () => {
  const first = getCodeDiagnostics('/a.ts', 'first').catch(() => [])
  const old = mocks.instances[0]
  disposeCodeDiagnostics(); await first
  const next = getCodeDiagnostics('/b.ts', 'next')
  old.emit('exit')
  const current = mocks.instances[1]
  expect(getCodeDiagnosticsState().pending).toBe(1)
  current.emit('message', { id: current.postMessage.mock.calls[0][0].id, diagnostics: [] })
  expect(await next).toEqual([])
})
it('releases an idle language worker on demand without interrupting an active project scan', async () => {
  const first = getCodeDiagnostics('/a.ts', 'first')
  const idleWorker = mocks.instances[0]
  idleWorker.emit('message', { id: idleWorker.postMessage.mock.calls[0][0].id, diagnostics: [] })
  await first
  const scan = getProjectDiagnostics({ root: '/project', documents: [] })
  const activeWorker = mocks.instances[1]
  releaseIdleCodeDiagnostics()
  expect(idleWorker.terminate).toHaveBeenCalledOnce()
  expect(activeWorker.terminate).not.toHaveBeenCalled()
  expect(getCodeDiagnosticsState()).toMatchObject({ running: true, pending: 1 })
  activeWorker.emit('message', { id: activeWorker.postMessage.mock.calls[0][0].id, project: { files: [], configurationErrors: [] } })
  await scan
  releaseIdleCodeDiagnostics()
  expect(activeWorker.terminate).toHaveBeenCalledOnce()
  expect(getCodeDiagnosticsState().running).toBe(false)
  const next = getCodeDiagnostics('/b.ts', 'next')
  const newWorker = mocks.instances[2]
  newWorker.emit('message', { id: newWorker.postMessage.mock.calls[0][0].id, diagnostics: [] })
  expect(await next).toEqual([])
})

it('bounds queued work across distinct paths', async () => {
  const active = getCodeDiagnostics('/active.ts', 'a').catch(error => error.message)
  const pending = Array.from({ length: 10 }, (_, index) => getCodeDiagnostics(`/queued-${index}.ts`, 'data').catch(error => error.message))
  expect(getCodeDiagnosticsState()).toMatchObject({ pending: 1, queued: 8, queuedBytes: 64 })
  expect(await pending[0]).toContain('繁忙')
  expect(await pending[1]).toContain('繁忙')
  disposeCodeDiagnostics()
  await active; await Promise.all(pending)
})

it('executes hover and file diagnostics without waiting for an active whole-project scan', async () => {
  const first = getCodeDiagnostics('/active.ts', 'a')
  const background = getProjectDiagnostics({ root: '/project', documents: [] })
  const hover = getProjectLanguage({ root: '/project', path: '/project/a.ts', documents: [], kind: 'hover', offset: 0 })
  const file = getCodeDiagnostics('/editing.ts', 'b')
  const worker = mocks.instances[0]
  const complete = (result: any) => worker.emit('message', { id: worker.postMessage.mock.calls.at(-1)[0].id, ...result })
  complete({ diagnostics: [] }); await first
  expect(worker.postMessage.mock.calls.at(-1)[0].kind).toBe('language')
  complete({ language: {} }); await hover
  expect(worker.postMessage.mock.calls.at(-1)[0].path).toBe('/editing.ts')
  complete({ diagnostics: [] }); await file
  const scanWorker = mocks.instances[1]
  expect(scanWorker.postMessage.mock.calls[0][0].kind).toBe('project')
  scanWorker.emit('message', { id: scanWorker.postMessage.mock.calls[0][0].id, project: { files: [], configurationErrors: [] } }); await background
})

it('releases the background compiler heap after fifteen idle seconds', async () => {
  vi.useFakeTimers()
  const scan = getProjectDiagnostics({ root: '/project', documents: [] })
  const worker = mocks.instances[0]
  worker.emit('message', { id: worker.postMessage.mock.calls[0][0].id, project: { files: [], configurationErrors: [] } })
  await scan
  await vi.advanceTimersByTimeAsync(15_000)
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(getCodeDiagnosticsState().running).toBe(false)
})


it('accepts bounded semantic token requests on the interactive language worker', async () => {
 const common = { root: '/project', path: '/project/App.vue', documents: [] }
 await expect(getProjectLanguage({ ...common, kind: 'semanticTokens', start: -1, length: 20 })).rejects.toThrow('范围无效')
 await expect(getProjectLanguage({ ...common, kind: 'semanticTokens', start: 0, length: 5_000_001 })).rejects.toThrow('范围无效')
 const request = getProjectLanguage({ ...common, kind: 'semanticTokens', start: 10, length: 100 })
 const worker = mocks.instances[0]
 const message = worker.postMessage.mock.calls[0][0]
 expect(message).toMatchObject({ kind: 'language', language: { ...common, kind: 'semanticTokens', start: 10, length: 100 } })
 worker.emit('message', { id: message.id, language: { semanticTokens: [20, 3, 2817] } })
 expect(await request).toEqual({ semanticTokens: [20, 3, 2817] })
})
