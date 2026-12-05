import type { Monaco } from "@monaco-editor/react"
import type { editor } from "monaco-editor"
import { releaseLinkedTags, requestEmmetCompletions } from "./linked-tag-worker-client"

export function registerEmmetCompletions(monaco: Monaco) {
  const owner = Symbol("emmet-completions")
  const models = new WeakMap<editor.ITextModel, number>()
  let sequence = 0, disposed = false
  const provider = monaco.languages.registerCompletionItemProvider(["html", "vue"], {
    triggerCharacters: ["!", ":", ".", "#", ">", "+", "*"],
    async provideCompletionItems(model, position, _context, token) {
      if (disposed || token.isCancellationRequested || model.getValueLength() > 2_000_000) return null
      const prefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
      if (!prefix || /\s$/.test(prefix) || prefix.length > 2000) return null
      let id = models.get(model)
      if (id === undefined) { id = ++sequence; models.set(model, id) }
      const version = model.getVersionId()
      const options = model.getOptions()
      const items = await requestEmmetCompletions(owner, id, model.getValue(), model.getOffsetAt(position), {
        indent: options.insertSpaces ? " ".repeat(Math.min(16, options.tabSize)) : "\t", newline: model.getEOL()
      })
      if (disposed || token.isCancellationRequested || model.isDisposed() || model.getVersionId() !== version) return null
      return {
        incomplete: true,
        suggestions: items.map(item => ({
          label: item.label, kind: monaco.languages.CompletionItemKind.Snippet,
          detail: "Emmet 缩写", documentation: { value: `\`\`\`html\n${item.text}\n\`\`\`` },
          insertText: item.text, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range: monaco.Range.fromPositions(model.getPositionAt(item.start), model.getPositionAt(item.end)),
          sortText: `0-${item.label}`
        }))
      }
    }
  })
  return { dispose() { disposed = true; provider.dispose(); releaseLinkedTags(owner) } }
}
