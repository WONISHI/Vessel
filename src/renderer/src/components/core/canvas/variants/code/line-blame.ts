import { monaco } from "./monaco"
import type { GitLineBlame } from "@vessel/type/git"

const escapeMarkdown = (value: string) => value.replace(/[\\`*_{}[\]()#+.!<>|~-]/g, "\\$&")

function relativeTime(timestamp: number) {
  const seconds = Math.max(0, (Date.now() - timestamp) / 1000)
  const [amount, unit] = seconds < 3600 ? [Math.floor(seconds / 60), "minute"] : seconds < 86400 ? [Math.floor(seconds / 3600), "hour"] : [Math.floor(seconds / 86400), "day"]
  return new Intl.RelativeTimeFormat("zh-CN", { numeric: "auto" }).format(-Number(amount), unit as Intl.RelativeTimeFormatUnit)
}

export function blamePresentation(blame: GitLineBlame): { label: string; hover: monaco.IMarkdownString } {
  if (blame.uncommitted) return { label: "尚未提交的修改", hover: { value: "此行包含尚未提交的修改。", isTrusted: false } }
  const summary = blame.message.split(/\r?\n/)[0]
  return {
    label: `${blame.author}，${relativeTime(blame.timestamp)} · ${summary.length > 100 ? summary.slice(0, 100) + "…" : summary}`,
    hover: { isTrusted: false, value: `**${escapeMarkdown(blame.author)}**${blame.email ? ` · ${escapeMarkdown(blame.email)}` : ""}  \n${escapeMarkdown(new Date(blame.timestamp).toLocaleString("zh-CN"))} · \`${blame.hash.slice(0, 8)}\`\n\n${escapeMarkdown(blame.message).replace(/\n/g, "  \n")}` }
  }
}

/** One debounced request for the active nonempty line; superseded responses never paint. */
export function registerLineBlame(editor: monaco.editor.IStandaloneCodeEditor, root: string) {
  if (!root || !window.electronAPI.git?.getLineBlame) return { dispose() { /* Git is unavailable. */ } }
  const decorations = editor.createDecorationsCollection()
  let timer: ReturnType<typeof setTimeout> | undefined
  let revision = 0
  let disposed = false
  let lastKey = ""
  const update = () => {
    const model = editor.getModel()
    const position = editor.getPosition()
    const focused = model && position && editor.hasTextFocus() && model.getLineContent(position.lineNumber).trim()
    const key = focused ? `${model.uri.toString()}:${model.getVersionId()}:${position.lineNumber}` : ""
    if (key && key === lastKey) return
    lastKey = key
    clearTimeout(timer)
    const request = ++revision
    decorations.clear()
    if (!model || !position || !editor.hasTextFocus() || !model.getLineContent(position.lineNumber).trim()) return
    const version = model.getVersionId()
    timer = setTimeout(() => {
      void window.electronAPI.git.getLineBlame(root, model.uri.fsPath, position.lineNumber, model.getValue()).then(blame => {
        if (!blame || disposed || request !== revision || model.isDisposed() || model.getVersionId() !== version || editor.getModel() !== model) return
        const presentation = blamePresentation(blame)
        const column = model.getLineMaxColumn(position.lineNumber)
        decorations.set([{
          range: new monaco.Range(position.lineNumber, column, position.lineNumber, column),
          options: {
            showIfCollapsed: true,
            hoverMessage: presentation.hover,
            after: { content: `    ${presentation.label}`, inlineClassName: "vessel-line-blame", cursorStops: monaco.editor.InjectedTextCursorStops.None }
          }
        }])
      }).catch(() => { /* No repository or history: keep the editor uncluttered. */ })
    }, 300)
  }
  const subscriptions = [editor.onDidChangeCursorPosition(update), editor.onDidChangeModelContent(update), editor.onDidFocusEditorText(update), editor.onDidBlurEditorText(update)]
  update()
  return { dispose() { disposed = true; revision++; clearTimeout(timer); subscriptions.forEach(subscription => subscription.dispose()); decorations.clear() } }
}
