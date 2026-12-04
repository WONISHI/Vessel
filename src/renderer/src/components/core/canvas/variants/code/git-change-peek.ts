import { monaco } from "./monaco"
import type { GitLineChange } from "./git-line-diff"

/** Show just the clicked hunk below its gutter marker without replacing the file model. */
export function openGitChangePeek(editor: monaco.editor.IStandaloneCodeEditor, change: GitLineChange, original: string, modified: string) {
  const language = editor.getModel()?.getLanguageId()
  const originalText = original.split(/\r\n|\r|\n/).slice(change.originalStart - 1, change.originalEnd - 1).join("\n")
  const modifiedText = modified.split(/\r\n|\r|\n/).slice(change.modifiedStart - 1, change.modifiedEnd - 1).join("\n")
  const host = document.createElement("div")
  host.className = "vessel-git-change-peek"
  host.setAttribute("role", "region")
  host.setAttribute("aria-label", "Git 行级变更")
  // Monaco owns the outer zone's display/height; lay out the preview inside it.
  const layout = document.createElement("div")
  layout.className = "vessel-git-change-layout"
  host.onmousedown = event => event.stopPropagation()
  host.onpointerdown = event => event.stopPropagation()
  const header = document.createElement("div")
  header.className = "vessel-git-change-header"
  const title = document.createElement("span")
  title.textContent = `HEAD → 当前内容 · 第 ${change.modifiedStart} 行 · +${change.modifiedEnd - change.modifiedStart} −${change.originalEnd - change.originalStart}`
  const close = document.createElement("button")
  close.type = "button"
  close.textContent = "×"
  close.setAttribute("aria-label", "关闭行级差异")
  header.append(title, close)
  const body = document.createElement("div")
  body.className = "vessel-git-change-body"
  layout.append(header, body)
  host.append(layout)
  let zone: string | undefined, disposed = false
  const height = Math.min(360, Math.max(120, 30 + (change.originalEnd - change.originalStart + change.modifiedEnd - change.modifiedStart + 1) * editor.getOption(monaco.editor.EditorOption.lineHeight)))
  editor.changeViewZones(accessor => { zone = accessor.addZone({ afterLineNumber: Math.min(editor.getModel()!.getLineCount(), Math.max(1, change.modifiedEnd - 1)), heightInPx: height, domNode: host, suppressMouseDown: false }) })
  const before = monaco.editor.createModel(originalText, language), after = monaco.editor.createModel(modifiedText, language)
  const diff = monaco.editor.createDiffEditor(body, { automaticLayout: true, readOnly: true, originalEditable: false, renderSideBySide: false, renderOverviewRuler: false, minimap: { enabled: false }, scrollBeyondLastLine: false, ignoreTrimWhitespace: false })
  diff.setModel({ original: before, modified: after })
  diff.getOriginalEditor().updateOptions({ lineNumbers: line => String(change.originalStart + line - 1) })
  diff.getModifiedEditor().updateOptions({ lineNumbers: line => String(change.modifiedStart + line - 1) })
  const dispose = () => {
    if (disposed) return
    disposed = true
    diff.dispose(); before.dispose(); after.dispose()
    if (zone) editor.changeViewZones(accessor => accessor.removeZone(zone!))
  }
  close.onclick = () => { dispose(); editor.focus() }
  host.onkeydown = event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dispose(); editor.focus() } }
  return { dispose }
}
