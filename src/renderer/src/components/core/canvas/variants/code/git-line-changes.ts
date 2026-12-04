import { monaco } from "./monaco"
import { acquireGitDiffWorker } from "./git-diff-worker-client"
import { openGitChangePeek } from "./git-change-peek"
import type { GitLineChange } from "./git-line-diff"

/** Keep Git IO out of typing; stale buffers and stale HEAD responses never paint. */
export function registerGitLineChanges(editor: monaco.editor.IStandaloneCodeEditor, root: string) {
  if (!root || !window.electronAPI.git?.getFileBaseline) return { dispose() { /* No workspace Git bridge. */ } }
  const decorations = editor.createDecorationsCollection()
  let baseline: string | null = null, revision = 0, request = 0, disposed = false, busy = false, queued = false
  let model = editor.getModel(), changes: GitLineChange[] = [], painted = ""
  let timer: ReturnType<typeof setTimeout> | undefined
  let peek: ReturnType<typeof openGitChangePeek> | undefined
  const clear = () => { peek?.dispose(); peek = undefined; changes = []; decorations.clear() }
  const compute = () => {
    queued = false
    if (disposed || !model || model.isDisposed() || baseline === null) return
    if (busy) { queued = true; return }
    painted = model.getValue()
    if (baseline.length + painted.length > 2_000_000) { clear(); return }
    busy = true
    worker.post({ version: revision, original: baseline, modified: painted })
  }
  const worker = acquireGitDiffWorker(result => {
    busy = false
    if (result.version === -1) { queued = false; clear(); return }
    if (!disposed && model && !model.isDisposed() && editor.getModel() === model && result.version === revision) {
      changes = result.changes
      decorations.set(changes.map(change => {
        const line = Math.max(1, Math.min(model!.getLineCount(), change.kind === "deleted" ? change.modifiedStart - 1 : change.modifiedStart))
        const end = Math.max(line, Math.min(model!.getLineCount(), change.modifiedEnd - 1))
        // 新增色取自用户参考截图；同时同步 index.css 的行号旁标记颜色。
        const color = { added: "#c5e6c7", modified: "#d29922", deleted: "#f85149" }[change.kind]
        return { range: new monaco.Range(line, 1, end, model!.getLineMaxColumn(end)), options: {
          isWholeLine: true, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          linesDecorationsClassName: `vessel-git-${change.kind}${change.kind === "deleted" && change.modifiedStart === 1 ? " vessel-git-deleted-before" : ""}`,
          linesDecorationsTooltip: `${{ added: "新增", modified: "修改", deleted: "删除" }[change.kind]}（相对 HEAD），点击查看差异`,
          minimap: { color, position: monaco.editor.MinimapPosition.Gutter },
          overviewRuler: { color, position: monaco.editor.OverviewRulerLane.Left }
        } }
      }))
    }
    if (queued) compute()
  })
  const schedule = () => {
    revision++; clear(); clearTimeout(timer)
    timer = setTimeout(compute, 250)
  }
  const refresh = () => {
    const current = editor.getModel()
    if (model !== current) { model = current; baseline = null; revision++; clear() }
    const token = ++request
    if (!current) return
    void window.electronAPI.git.getFileBaseline(root, current.uri.fsPath).then(value => {
      if (disposed || token !== request || current.isDisposed() || editor.getModel() !== current) return
      if (baseline !== value) { baseline = value; schedule() }
    }).catch(() => {
      if (!disposed && token === request && editor.getModel() === current) { baseline = null; schedule() }
    })
  }
  const refreshFocused = () => { if (editor.hasTextFocus()) refresh() }
  const subscriptions = [editor.onDidChangeModelContent(schedule), editor.onDidChangeModel(refresh), editor.onDidFocusEditorText(refresh), editor.onMouseDown(event => {
    if (!event.event.leftButton || event.target.type !== monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS || !event.target.position || !model || baseline === null) return
    const line = event.target.position.lineNumber
    const change = changes.find(change => change.kind === "deleted" ? line === Math.max(1, change.modifiedStart - 1) : line >= change.modifiedStart && line < change.modifiedEnd)
    if (!change) return
    event.event.preventDefault()
    peek?.dispose()
    peek = openGitChangePeek(editor, change, baseline, painted)
  })]
  window.addEventListener("vessel:git-changed", refreshFocused)
  window.addEventListener("vessel:git-repository-updated", refreshFocused)
  window.addEventListener("focus", refreshFocused)
  refresh()
  return { dispose() {
    disposed = true; request++; clearTimeout(timer); clear()
    subscriptions.forEach(subscription => subscription.dispose()); worker.dispose()
    window.removeEventListener("vessel:git-changed", refreshFocused)
    window.removeEventListener("vessel:git-repository-updated", refreshFocused)
    window.removeEventListener("focus", refreshFocused)
  } }
}
