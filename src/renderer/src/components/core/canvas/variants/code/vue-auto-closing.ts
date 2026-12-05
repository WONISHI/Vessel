import type { Monaco } from "@monaco-editor/react"
import type { editor, IDisposable } from "monaco-editor"
import { releaseLinkedTags, requestAutoClosingTag } from "./linked-tag-worker-client"

/** Vue's custom tokenizer does not install HTML's editing features. */
export function registerVueAutoClosingTags(instance: editor.IStandaloneCodeEditor, monaco: Monaco) {
  const owner = Symbol("vue-auto-close")
  let disposed = false
  // Monaco's CodeEditorWidget emits onDidType after updating all cursor positions.
  // It is omitted from the standalone declaration; model-change events fire too early
  // and also include paste, undo and programmatic edits.
  const typingEditor = instance as editor.IStandaloneCodeEditor & { onDidType(listener: (text: string) => void): IDisposable }
  const subscription = typingEditor.onDidType(text => {
    if (text !== ">") return
    const model = instance.getModel()
    const selections = instance.getSelections()
    if (!model || model.getLanguageId() !== "vue" || selections?.length !== 1 || !selections[0].isEmpty()) return
    const position = selections[0].getPosition()
    const version = model.getVersionId()
    void requestAutoClosingTag(owner, 0, model.getValue(), model.getOffsetAt(position)).then(closingTag => {
      if (!closingTag || disposed || model.isDisposed() || instance.getModel() !== model || model.getVersionId() !== version) return
      const selection = instance.getSelections()
      if (selection?.length !== 1 || !selection[0].isEmpty() || !selection[0].getPosition().equals(position)) return
      instance.executeEdits("vessel.vue-auto-close", [{ range: monaco.Range.fromPositions(position), text: closingTag }], selection)
      instance.pushUndoStop()
    })
  })
  return { dispose() { disposed = true; subscription.dispose(); releaseLinkedTags(owner) } }
}
