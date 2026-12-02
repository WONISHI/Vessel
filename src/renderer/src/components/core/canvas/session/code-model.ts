import type { editor } from 'monaco-editor'
const owners = new Map<editor.ITextModel, Set<editor.IStandaloneCodeEditor>>()

/** Split editors can share a model: dispose it only after its final owner is gone. */
export function retainCodeModel(instance: editor.IStandaloneCodeEditor) {
  const model = instance.getModel()
  if (!model) return () => {}
  let users = owners.get(model)
  if (!users) { users = new Set(); owners.set(model, users) }
  users.add(instance)
  return () => {
    users!.delete(instance)
    queueMicrotask(() => {
      if (users!.size || owners.get(model) !== users) return
      owners.delete(model)
      if (!model.isDisposed()) model.dispose()
    })
  }
}

/** Definition previews may create models without an editor; never dispose an owned model. */
export function disposeUnusedCodeModel(model: editor.ITextModel) {
  if (!model.isDisposed() && !owners.get(model)?.size) model.dispose()
}

/** Briefly block typing in affected editors while the project batch is committed. */
export function lockCodeModels(models: editor.ITextModel[], readOnly: editor.EditorOption.readOnly) {
  const changed = new Map<editor.IStandaloneCodeEditor, editor.ITextModel>()
  for (const model of models) {
    for (const instance of owners.get(model) ?? []) {
      if (instance.getOption(readOnly)) continue
      instance.updateOptions({ readOnly: true })
      changed.set(instance, model)
    }
  }
  return () => changed.forEach((model, instance) => {
    if (owners.get(model)?.has(instance)) instance.updateOptions({ readOnly: false })
  })
}

const projectEdits = new WeakSet<editor.ITextModel>()
export const isProjectModelEdit = (model: editor.ITextModel) => projectEdits.has(model)

export function updateProjectModel(model: editor.ITextModel, content: string) {
  projectEdits.add(model)
  try {
    model.pushStackElement()
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content.replace(/^\uFEFF/, "") }], () => [])
    model.pushStackElement()
  } finally { projectEdits.delete(model) }
}
