import type { editor } from "monaco-editor"
import { toast } from "sonner"

export const manualCodeSavers = new WeakMap<object, () => Promise<void>>()
const pending = new WeakMap<editor.IStandaloneCodeEditor, Promise<void>>()

/** Formatting never runs on autosave. A stale formatter response must not overwrite newer typing. */
export function formatAndSaveCode(instance: editor.IStandaloneCodeEditor, path: string, save: (value: string) => Promise<void>, apply: (edit: () => void) => void): Promise<void> {
  const running = pending.get(instance)
  if (running) return running
  const operation = (async () => {
    const model = instance.getModel()
    if (!model) return
    const version = model.getVersionId(), source = model.getValue()
    let formatted: string | null = null, failure: unknown
    try { formatted = await window.electronAPI.formatCodeFile(path, source, model.getOptions()) }
    catch (error) { failure = error }
    if (model.isDisposed() || instance.getModel() !== model) return
    const stale = model.getVersionId() !== version
    if (!stale && formatted !== null && formatted !== source) {
      const view = instance.saveViewState()
      instance.pushUndoStop()
      apply(() => instance.executeEdits("vessel.formatOnSave", [{ range: model.getFullModelRange(), text: formatted! }]))
      instance.pushUndoStop()
      instance.restoreViewState(view)
    }
    await save(model.getValue())
    if (failure) toast.warning("已保存，格式化未完成", { description: failure instanceof Error ? failure.message : String(failure) })
    else if (stale) toast.info("内容已变化，已保存最新内容；再次保存可重新格式化")
  })()
  pending.set(instance, operation)
  void operation.finally(() => { if (pending.get(instance) === operation) pending.delete(instance) }).catch(() => {})
  return operation
}
