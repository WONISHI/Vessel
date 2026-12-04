import { afterEach, expect, it, vi } from 'vitest'
import { registerInlineDiagnostics } from '@/components/core/canvas/variants/code/inline-diagnostics'

const mock = vi.hoisted(() => ({ markers: [] as any[], changed: undefined as undefined | ((uris: any[]) => void), reads: 0 }))
vi.mock('@/components/core/canvas/variants/code/monaco', () => ({ monaco: {
  MarkerSeverity: { Error: 8, Warning: 4, Info: 2 },
  Range: class { constructor(public startLineNumber: number, public startColumn: number, public endLineNumber: number, public endColumn: number) {} },
  editor: { getModelMarkers: () => { mock.reads++; return mock.markers }, onDidChangeMarkers: (callback: typeof mock.changed) => { mock.changed = callback; return { dispose: vi.fn() } }, InjectedTextCursorStops: { None: 3 } }
} }))
afterEach(() => { mock.markers = []; mock.changed = undefined; mock.reads = 0; vi.useRealTimers() })

it('groups duplicate diagnostics by visible line, prioritizes errors and responds only to the current model', () => {
  const uri = { toString: () => 'file:///repo/a.ts' }
  const decorations = { set: vi.fn(), clear: vi.fn(), dispose: vi.fn() }
  let content!: () => void, scroll!: () => void
  const editor = {
    getModel: () => ({ uri, getLineCount: () => 10, getLineMaxColumn: () => 20 }), getVisibleRanges: () => [{ startLineNumber: 1, endLineNumber: 5 }], createDecorationsCollection: () => decorations,
    onDidChangeModel: () => ({ dispose: vi.fn() }), onDidChangeModelContent: (callback: () => void) => { content = callback; return { dispose: vi.fn() } }, onDidScrollChange: (callback: () => void) => { scroll = callback; return { dispose: vi.fn() } }
  }
  mock.markers = [
    { startLineNumber: 2, severity: 4, message: 'Warning' }, { startLineNumber: 2, severity: 8, message: 'Error reason\nmore details' },
    { startLineNumber: 2, severity: 8, message: 'Error reason\nmore details' }, { startLineNumber: 3, severity: 2, message: 'Info' }, { startLineNumber: 8, severity: 8, message: 'Offscreen' }
  ]
  const binding = registerInlineDiagnostics(editor as any)
  const entries = decorations.set.mock.calls.at(-1)![0]
  expect(entries).toHaveLength(1)
  expect(entries[0].range).toMatchObject({ startLineNumber: 2, startColumn: 20 })
  expect(entries[0].options.after.content).toBe('  Error reason more details（另 1 项）')
  expect(entries[0].options.after.inlineClassName).toBe('vessel-inline-error')
  expect(entries[0].options.hoverMessage[0]).toMatchObject({ isTrusted: false })
  decorations.set.mockClear()
  mock.changed!([{ toString: () => 'file:///other.ts' }])
  expect(decorations.set).not.toHaveBeenCalled()
  content(); expect(decorations.clear).toHaveBeenCalledOnce()
  mock.markers = [{ startLineNumber: 1, severity: 4, message: 'New warning' }]
  mock.changed!([uri]); scroll()
  expect(decorations.set.mock.calls.at(-1)![0][0].options.after.inlineClassName).toBe('vessel-inline-warning')
  binding.dispose()
  expect(decorations.clear).toHaveBeenCalledTimes(2)
})

it('reuses the marker index, batches scroll events and skips identical visible decorations', () => {
  vi.useFakeTimers()
  const uri = { toString: () => 'file:///repo/a.ts' }
  let start = 1, scroll!: (event?: unknown) => void
  const decorations = { set: vi.fn(), clear: vi.fn() }
  const model = { uri, getLineCount: () => 10000, getLineMaxColumn: () => 20 }
  mock.markers = Array.from({ length: 10000 }, (_, index) => ({ startLineNumber: index + 1, severity: 8, message: `error ${index}` }))
  const binding = registerInlineDiagnostics({ getModel: () => model, getVisibleRanges: () => [{ startLineNumber: start, endLineNumber: start + 9 }], createDecorationsCollection: () => decorations,
    onDidChangeModel: () => ({ dispose: vi.fn() }), onDidChangeModelContent: () => ({ dispose: vi.fn() }), onDidScrollChange: (callback: typeof scroll) => { scroll = callback; return { dispose: vi.fn() } } } as any)
  expect(mock.reads).toBe(1)
  expect(decorations.set.mock.lastCall![0]).toHaveLength(10)
  for (let i = 0; i < 40; i++) scroll()
  vi.advanceTimersByTime(32)
  expect(mock.reads).toBe(1)
  expect(decorations.set).toHaveBeenCalledOnce()
  start = 5000
  for (let i = 0; i < 40; i++) scroll()
  vi.advanceTimersByTime(32)
  expect(mock.reads).toBe(1)
  expect(decorations.set).toHaveBeenCalledTimes(2)
  expect(decorations.set.mock.lastCall![0][0].range.startLineNumber).toBe(5000)
  binding.dispose()
})
