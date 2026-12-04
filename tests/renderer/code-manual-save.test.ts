import { afterEach, expect, it, vi } from 'vitest'
import { formatAndSaveCode } from '@/components/core/canvas/variants/code/manual-save'
import { toast } from 'sonner'
vi.mock('sonner', () => ({ toast: { warning: vi.fn(), info: vi.fn() } }))
afterEach(() => { vi.unstubAllGlobals() })
function fixture() {
  let text = 'const value=1', version = 1, disposed = false
  const model = { getValue: () => text, getVersionId: () => version, getOptions: () => ({ tabSize: 2, insertSpaces: true }), getFullModelRange: () => ({}), isDisposed: () => disposed }
  const edit = (value: string) => { text = value; version++ }
  const editor = { getModel: () => model, executeEdits: vi.fn((_name, edits) => edit(edits[0].text)), pushUndoStop: vi.fn(), saveViewState: () => ({ cursor: 1 }), restoreViewState: vi.fn() }
  const format = vi.fn(async () => 'const value = 1;\n'), save = vi.fn(async (_value: string) => {})
  vi.stubGlobal('electronAPI', { formatCodeFile: format })
  const run = () => formatAndSaveCode(editor as any, '/repo/a.ts', save, apply => apply())
  return { model, editor, format, save, run, edit, dispose: () => { disposed = true } }
}
it('formats with model indentation, keeps undo boundaries and view state, then saves the formatted buffer', async () => {
  const f = fixture()
  await f.run()
  expect(f.format).toHaveBeenCalledWith('/repo/a.ts', 'const value=1', { tabSize: 2, insertSpaces: true })
  expect(f.save).toHaveBeenCalledExactlyOnceWith('const value = 1;\n')
  expect(f.editor.pushUndoStop).toHaveBeenCalledTimes(2)
  expect(f.editor.restoreViewState).toHaveBeenCalledWith({ cursor: 1 })
})
it('never replaces newer typing with a stale formatter response', async () => {
  const f = fixture()
  let finish!: (value: string) => void
  f.format.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const saving = f.run()
  f.edit('newer content')
  finish('old formatted content')
  await saving
  expect(f.editor.executeEdits).not.toHaveBeenCalled()
  expect(f.save).toHaveBeenCalledWith('newer content')
})
it('saves unformatted content and reports configuration or syntax errors instead of losing the save', async () => {
  const f = fixture()
  f.format.mockRejectedValueOnce(new Error('invalid syntax'))
  await f.run()
  expect(f.save).toHaveBeenCalledWith('const value=1')
  expect(toast.warning).toHaveBeenCalledWith('已保存，格式化未完成', { description: 'invalid syntax' })
})
it('cancels a closed model and coalesces repeated manual saves', async () => {
  const f = fixture()
  let finish!: (value: string) => void
  f.format.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const saving = f.run(), repeated = f.run()
  expect(saving).toBe(repeated)
  f.dispose(); finish('formatted')
  await saving
  expect(f.save).not.toHaveBeenCalled()
})
it('propagates write failures and releases the save lock for retry', async () => {
  const f = fixture()
  f.save.mockRejectedValueOnce(new Error('disk unavailable'))
  await expect(f.run()).rejects.toThrow('disk unavailable')
  await f.run()
  expect(f.save).toHaveBeenCalledTimes(2)
})
