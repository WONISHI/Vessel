import type { editor } from "monaco-editor"
import { CONTENT_SEARCH_DEFAULT_LIMIT } from "@vessel/type"

interface SearchHighlights {
  query: string
  regex: boolean
  caseSensitive: boolean
  wholeWord: boolean
  paths: ReadonlySet<string>
  selected?: { path: string; line: number; column: number } | null
}

const searches = new Map<symbol, SearchHighlights>()
const listeners = new Set<() => void>()

/** Publish only matching files so excluded or dismissed results never receive decorations. */
export function setEditorSearchHighlights(owner: symbol, search: SearchHighlights) {
  searches.set(owner, search)
  listeners.forEach(update => update())
}

export function clearEditorSearchHighlights(owner: symbol) {
  if (searches.delete(owner)) listeners.forEach(update => update())
}

/** Keep workspace search decorations separate from the editor's own Find widget. */
export function registerEditorSearchHighlights(code: editor.IStandaloneCodeEditor, path: string) {
  const decorations = code.createDecorationsCollection()
  let previous = ""
  let previousQuery = ""
  let matches: editor.FindMatch[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const update = (force = false) => {
    const model = code.getModel()
    const search = [...searches.values()].reverse().find(search => search.query && search.paths.has(path))
    const selected = search?.selected?.path === path ? search.selected : null
    const key = search ? JSON.stringify([search.query, search.regex, search.caseSensitive, search.wholeWord, selected?.line, selected?.column]) : ""
    if (!force && key === previous) return
    previous = key
    if (!search || !model || model.isDisposed()) { decorations.clear(); return }
    const separators = search.wholeWord ? "`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/? \t\r\n" : null
    try {
      const queryKey = JSON.stringify([search.query, search.regex, search.caseSensitive, search.wholeWord])
      // 选择另一个结果只改变装饰样式，不重新全文 findMatches；输入或替换 model 必须 force 更新。
      // previous 包含选中位置，previousQuery 不包含；合并两者会让点击结果再次触发全文搜索。
      if (force || queryKey !== previousQuery) {
        matches = model.findMatches(search.query, model.getFullModelRange(), search.regex, search.caseSensitive, separators, false, CONTENT_SEARCH_DEFAULT_LIMIT)
        previousQuery = queryKey
      }
      decorations.set(matches.map(({ range }) => ({
        range,
        options: {
          description: "vessel-workspace-search-match",
          className: selected?.line === range.startLineNumber && selected.column === range.startColumn ? "currentFindMatch" : "findMatch",
          stickiness: 1 // NeverGrowsWhenTypingAtEdges
        }
      })))
    } catch {
      // Invalid expressions can briefly exist while typing a query.
      decorations.clear()
    }
  }
  const refresh = () => update()
  listeners.add(refresh)
  const content = code.onDidChangeModelContent(() => {
    clearTimeout(timer)
    timer = setTimeout(() => update(true), 150)
  })
  const model = code.onDidChangeModel(() => update(true))
  update(true)
  return { dispose() {
    clearTimeout(timer)
    listeners.delete(refresh)
    content.dispose()
    model.dispose()
    decorations.clear()
  } }
}
