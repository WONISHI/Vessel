import { useEffect, useMemo, useState } from "react"
import type { ContentMatch, ContentSearchResult } from "@vessel/type"
import type { editor } from "monaco-editor"

export function modelSearchMatches(model: editor.ITextModel, path: string, relativePath: string, query: string, regex: boolean, caseSensitive: boolean, wholeWord: boolean): ContentMatch[] {
  const separators = wholeWord ? "`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?" + " \t\r\n" : null
  return model.findMatches(query, model.getFullModelRange(), regex, caseSensitive, separators, false, Number.MAX_SAFE_INTEGER).map(({ range }) => {
    const line = model.getLineContent(range.startLineNumber)
    const column = range.startColumn - 1
    const start = Math.max(0, column - 120)
    const end = Math.min(line.length, range.endColumn - 1 + 240)
    return { path, relativePath, line: range.startLineNumber, column: range.startColumn, text: line.slice(start, end), ranges: [{ start: column - start, end: range.endColumn - 1 - start }] }
  })
}

/** Refresh only files in the search result from their editor models, including unsaved edits. */
export function useLiveSearchResults(base: ContentSearchResult, query: string, regex: boolean, caseSensitive: boolean, wholeWord: boolean): ContentSearchResult {
  const [overlay, setOverlay] = useState<{ base: ContentSearchResult; files: Map<string, ContentMatch[]> }>()
  useEffect(() => {
    if (!query || !base.matches.length) return
    let disposed = false
    const cleanup: (() => void)[] = []
    const paths = new Map(base.matches.map(match => [match.path, match.relativePath]))
    void import("@/components/core/canvas/variants/code/monaco").then(({ monaco }) => {
      if (disposed) return
      const bind = (model: editor.ITextModel) => {
        const path = model.uri.fsPath
        const relativePath = paths.get(path)
        if (relativePath === undefined) return
        let timer: ReturnType<typeof setTimeout> | undefined
        const update = () => {
          if (disposed || model.isDisposed()) return
          const matches = modelSearchMatches(model, path, relativePath, query, regex, caseSensitive, wholeWord)
          setOverlay(previous => {
            const files = new Map(previous?.base === base ? previous.files : [])
            files.set(path, matches)
            return { base, files }
          })
        }
        const subscription = model.onDidChangeContent(() => { clearTimeout(timer); timer = setTimeout(update, 250) })
        const disposing = model.onWillDispose(() => { clearTimeout(timer); update(); subscription.dispose() })
        cleanup.push(() => { clearTimeout(timer); subscription.dispose(); disposing.dispose() })
        update()
      }
      monaco.editor.getModels().forEach(bind)
      const subscription = monaco.editor.onDidCreateModel(bind)
      cleanup.push(() => subscription.dispose())
    }).catch(error => console.error("搜索结果同步失败", error))
    return () => { disposed = true; cleanup.forEach(close => close()) }
  }, [base, query, regex, caseSensitive, wholeWord])
  return useMemo(() => {
    if (overlay?.base !== base) return base
    const seen = new Set<string>()
    const matches: ContentMatch[] = []
    for (const match of base.matches) {
      const replacement = overlay.files.get(match.path)
      if (!replacement) matches.push(match)
      else if (!seen.has(match.path)) { seen.add(match.path); for (const updated of replacement) matches.push(updated) }
    }
    return { ...base, matches }
  }, [base, overlay])
}
