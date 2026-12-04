import { monaco } from "./monaco"
import type { GitLineBlame } from "@vessel/type/git"

const escapeMarkdown = (value: string) => value.replace(/[\\`*_{}[\]()#+.!<>|~-]/g, "\\$&")

const relativeFormatter = new Intl.RelativeTimeFormat("zh-CN", { numeric: "auto" })

function relativeTime(timestamp: number) {
  const seconds = Math.max(0, (Date.now() - timestamp) / 1000)
  const [amount, unit] = seconds < 3600 ? [Math.floor(seconds / 60), "minute"] : seconds < 86400 ? [Math.floor(seconds / 3600), "hour"] : [Math.floor(seconds / 86400), "day"]
  return relativeFormatter.format(-Number(amount), unit as Intl.RelativeTimeFormatUnit)
}

export function blamePresentation(blame: GitLineBlame): { label: string; hover: monaco.IMarkdownString } {
  if (blame.uncommitted) return { label: "尚未提交的修改", hover: { value: "此行包含尚未提交的修改。", isTrusted: false } }
  const summary = blame.message.split(/\r?\n/)[0]
  return {
    label: `${blame.author}，${relativeTime(blame.timestamp)} · ${summary.length > 100 ? summary.slice(0, 100) + "…" : summary}`,
    hover: { isTrusted: false, value: `**${escapeMarkdown(blame.author)}**${blame.email ? ` · ${escapeMarkdown(blame.email)}` : ""}  \n${escapeMarkdown(new Date(blame.timestamp).toLocaleString("zh-CN"))} · \`${blame.hash.slice(0, 8)}\`\n\n${escapeMarkdown(blame.message).replace(/\n/g, "  \n")}` }
  }
}

/**
 * 首次预热全文件 blame；后续光标移动同步读取快照，保留“聚焦即出现、切行不闪烁”的体验。
 * 输入后先映射未改动行、将触碰行标记为未提交，停止输入 400ms 再向 Git 校准，不能逐光标查询 Git。
 * 快照/epoch 防止旧结果覆盖新内容；requestId + cancelBlame 则真正停止旧进程，两者不可互相替代。
 */
export function registerLineBlame(editor: monaco.editor.IStandaloneCodeEditor, root: string) {
  const api = window.electronAPI.git
  if (!root || !api?.getLineBlame) return { dispose() { /* Git is unavailable. */ } }
  const decorations = editor.createDecorationsCollection()
  const uncommitted: GitLineBlame = { hash: "0".repeat(40), author: "你", email: "", timestamp: 0, message: "尚未提交的修改", uncommitted: true }
  let model = editor.getModel(), snapshot: { version: number; lines: (GitLineBlame | null)[] } | undefined
  let epoch = 0, disposed = false, editing = false, painted = "", filePending = ""
  let timer: ReturnType<typeof setTimeout> | undefined
  const lines = new Map<number, GitLineBlame | null>(), pending = new Set<string>()
  let lineVersion = model?.getVersionId()
  const requests = new Set<string>()
  // 内容变更、仓库失效、查询替换及销毁都需取消进程；单纯清空 pending 只会丢结果，不会节省 CPU。
  const cancelRequests = () => { requests.forEach(id => { void api.cancelBlame?.(id).catch(() => {}) }); requests.clear() }
  const requestId = () => { const id = crypto.randomUUID(); requests.add(id); return id }
  const clear = () => { if (painted) decorations.clear(); painted = "" }
  const reset = () => { cancelRequests(); epoch++; editing = false; clearTimeout(timer); snapshot = undefined; filePending = ""; lines.clear(); pending.clear(); lineVersion = model?.getVersionId() }
  const current = (source: monaco.editor.ITextModel, version: number, request: number) => !disposed && request === epoch && !source.isDisposed() && editor.getModel() === source && source.getVersionId() === version
  const paint = (line: number, blame: GitLineBlame | null) => {
    if (!model || !blame) { clear(); return }
    const presentation = blamePresentation(blame)
    const column = model.getLineMaxColumn(line)
    const key = `${model.uri}:${model.getVersionId()}:${line}:${column}:${presentation.label}:${blame.hash}`
    if (painted === key) return
    decorations.set([{
      range: new monaco.Range(line, column, line, column),
      options: { showIfCollapsed: true, hoverMessage: presentation.hover,
        after: { content: `    ${presentation.label}`, inlineClassName: "vessel-line-blame", cursorStops: monaco.editor.InjectedTextCursorStops.None } }
    }])
    painted = key
  }
  const loadLine = (source: monaco.editor.ITextModel, line: number) => {
    const version = source.getVersionId(), request = epoch, key = `${request}:${version}:${line}`
    if (pending.has(key)) return
    cancelRequests()
    pending.add(key)
    const id = requestId()
    void api.getLineBlame(root, source.uri.fsPath, line, source.getValue(), id).then(blame => {
      if (!current(source, version, request)) return
      lines.set(line, blame)
      if (editor.hasTextFocus() && editor.getPosition()?.lineNumber === line) paint(line, blame)
    }).catch(() => { /* No repository or history. */ }).finally(() => { pending.delete(key); requests.delete(id) })
  }
  const loadFile = () => {
    const source = model
    if (!source || source.isDisposed() || !api.getFileBlame || source.getValueLength() > 2_000_000 || source.getLineCount() > 100_000) return false
    const version = source.getVersionId(), request = epoch, key = `${request}:${version}`
    if (filePending === key) return true
    cancelRequests()
    filePending = key
    const id = requestId()
    void api.getFileBlame(root, source.uri.fsPath, source.getValue(), id).then(result => {
      if (!current(source, version, request)) return
      const values: (GitLineBlame | null)[] = Array(source.getLineCount()).fill(null)
      for (const range of result?.ranges ?? []) values.fill(result!.commits[range.commit] ?? null, Math.max(0, range.start - 1), Math.min(values.length, range.start - 1 + range.count))
      snapshot = { version, lines: values }
      update()
    }).catch(() => {
      if (!current(source, version, request)) return
      const position = editor.getPosition()
      if (position && editor.hasTextFocus()) loadLine(source, position.lineNumber)
    }).finally(() => { requests.delete(id); if (filePending === key) filePending = "" })
    return true
  }
  const update = () => {
    const source = editor.getModel()
    if (model !== source) { model = source; reset(); clear() }
    const position = editor.getPosition()
    if (!source || !position || position.lineNumber > source.getLineCount() || !editor.hasTextFocus() || !source.getLineContent(position.lineNumber).trim()) { clear(); return }
    const version = source.getVersionId()
    if (lineVersion !== version) { lines.clear(); lineVersion = version }
    if (snapshot?.version === version) { paint(position.lineNumber, snapshot.lines[position.lineNumber - 1] ?? null); return }
    if (lines.has(position.lineNumber)) { paint(position.lineNumber, lines.get(position.lineNumber)!); return }
    clear()
    if (editing) return
    if (!loadFile()) loadLine(source, position.lineNumber)
  }
  const edited = (event: monaco.editor.IModelContentChangedEvent) => {
    editing = true
    cancelRequests()
    epoch++; filePending = ""; lines.clear(); pending.clear()
    if (snapshot && model && model.getValueLength() <= 2_000_000 && model.getLineCount() <= 100_000 && !event.isFlush && !event.isEolChange && event.changes.length) {
      // 倒序应用 Monaco 变更，避免前一处修改使后一处的旧坐标偏移。
      // 小编辑用 splice 避免每次按键复制整份行数组；大粘贴改用数组拼接，避免 spread 参数过多溢出。
      for (const change of [...event.changes].sort((a, b) => b.rangeOffset - a.rangeOffset)) {
        const count = change.text.split(/\r\n|\r|\n/).length
        if (count <= 1024) snapshot.lines.splice(change.range.startLineNumber - 1, change.range.endLineNumber - change.range.startLineNumber + 1, ...Array(count).fill(uncommitted))
        else snapshot.lines = snapshot.lines.slice(0, change.range.startLineNumber - 1).concat(Array(count).fill(uncommitted), snapshot.lines.slice(change.range.endLineNumber))
      }
      snapshot.version = model.getVersionId()
    } else snapshot = undefined
    update()
    clearTimeout(timer)
    timer = setTimeout(() => { editing = false; if (editor.hasTextFocus() && !loadFile()) update() }, 400)
  }
  const invalidate = (event: Event) => {
    const directory = (event as CustomEvent<unknown>).detail
    if (typeof directory === "string" && directory !== root) return
    reset(); update()
  }
  const refresh = () => { if (editor.hasTextFocus()) { epoch++; filePending = ""; loadFile() } }
  const subscriptions = [editor.onDidChangeCursorPosition(update), editor.onDidChangeModelContent(edited), editor.onDidChangeModel(() => { update(); loadFile() }), editor.onDidFocusEditorText(update), editor.onDidBlurEditorText(clear)]
  window.addEventListener("vessel:git-changed", invalidate)
  window.addEventListener("vessel:git-repository-updated", invalidate)
  window.addEventListener("focus", refresh)
  loadFile()
  update()
  return { dispose() {
    disposed = true; cancelRequests(); epoch++; clearTimeout(timer); subscriptions.forEach(subscription => subscription.dispose()); clear()
    window.removeEventListener("vessel:git-changed", invalidate)
    window.removeEventListener("vessel:git-repository-updated", invalidate)
    window.removeEventListener("focus", refresh)
  } }
}
