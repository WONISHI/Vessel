import { monaco } from "./monaco"

/**
 * 原实现每次 scroll 都扫描全部 marker 并重设装饰，大量报错时会放大滚动开销。
 * marker 变化才重建按行排序的索引；滚动按帧合并，二分定位可见范围，最多显示 300 行。
 * dirty=需重建索引，stale=输入后等待新 marker，painted=上次可见结果签名，三者职责不同。
 */
export function registerInlineDiagnostics(editor: monaco.editor.IStandaloneCodeEditor) {
  const decorations = editor.createDecorationsCollection()
  let disposed = false, dirty = true, stale = false, painted = ""
  let indexed: { line: number; markers: monaco.editor.IMarker[] }[] = []
  let cancelFrame: (() => void) | undefined
  const refresh = () => {
    const model = editor.getModel()
    if (disposed || !model || stale) return
    if (dirty) {
      const groups = new Map<number, Map<string, monaco.editor.IMarker>>()
      for (const marker of monaco.editor.getModelMarkers({ resource: model.uri })) {
        if (marker.severity < monaco.MarkerSeverity.Warning || marker.startLineNumber > model.getLineCount()) continue
        let group = groups.get(marker.startLineNumber)
        if (!group) { group = new Map(); groups.set(marker.startLineNumber, group) }
        const existing = group.get(marker.message)
        if (!existing || existing.severity < marker.severity) group.set(marker.message, marker)
      }
      indexed = [...groups].map(([line, markers]) => ({ line, markers: [...markers.values()].sort((a, b) => b.severity - a.severity) })).sort((a, b) => a.line - b.line)
      dirty = false
    }
    const visible: typeof indexed = [], seen = new Set<number>()
    for (const range of editor.getVisibleRanges()) {
      let left = 0, right = indexed.length
      while (left < right) { const middle = (left + right) >>> 1; if (indexed[middle].line < range.startLineNumber) left = middle + 1; else right = middle }
      for (let i = left; i < indexed.length && indexed[i].line <= range.endLineNumber && visible.length < 300; i++) {
        if (!seen.has(indexed[i].line)) { seen.add(indexed[i].line); visible.push(indexed[i]) }
      }
    }
    const key = JSON.stringify(visible.map(({ line, markers }) => [line, model.getLineMaxColumn(line), markers.map(marker => [marker.severity, marker.message])]))
    // 即使光标/滚动事件频繁，内容和列位置未变也不能反复 decorations.set，避免额外排版。
    if (key === painted) return
    painted = key
    decorations.set(visible.map(({ line, markers }) => {
      const primary = markers[0], end = model.getLineMaxColumn(line)
      const text = primary.message.replace(/\s+/g, " ").slice(0, 180)
      return { range: new monaco.Range(line, end, line, end), options: {
        description: "vessel-inline-diagnostic", showIfCollapsed: true,
        hoverMessage: markers.map(marker => ({ value: marker.message, isTrusted: false })),
        after: { content: `  ${text}${markers.length > 1 ? `（另 ${markers.length - 1} 项）` : ""}`, inlineClassName: primary.severity === monaco.MarkerSeverity.Error ? "vessel-inline-error" : "vessel-inline-warning", cursorStops: monaco.editor.InjectedTextCursorStops.None }
      } }
    }))
  }
  const schedule = () => {
    if (disposed || cancelFrame) return
    const run = () => { cancelFrame = undefined; refresh() }
    if (typeof requestAnimationFrame === "function") { const frame = requestAnimationFrame(run); cancelFrame = () => cancelAnimationFrame(frame) }
    else { const timer = setTimeout(run, 16); cancelFrame = () => clearTimeout(timer) }
  }
  const markers = monaco.editor.onDidChangeMarkers(uris => { if (uris.some(uri => uri.toString() === editor.getModel()?.uri.toString())) { dirty = true; stale = false; refresh() } })
  const model = editor.onDidChangeModel(() => { dirty = true; stale = false; painted = ""; decorations.clear(); refresh() })
  const content = editor.onDidChangeModelContent(() => { stale = true; painted = ""; decorations.clear() })
  // 输入已使旧 marker 位置失效，滚动不能重新画回旧错误；只有新的 marker 通知才能解除 stale。
  const scroll = editor.onDidScrollChange(event => { if (event?.scrollTopChanged !== false) schedule() })
  refresh()
  return { dispose() { disposed = true; cancelFrame?.(); [markers, model, content, scroll].forEach(value => value.dispose()); indexed = []; decorations.clear() } }
}
