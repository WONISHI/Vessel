import { useEffect, useMemo, useRef, useState } from "react"
import { CONTENT_SEARCH_DEFAULT_LIMIT, type ContentMatch, type ContentSearchResult } from "@vessel/type"
import type { editor } from "monaco-editor"
import { getSearchEditorModels, onSearchEditorModels } from "./editor-models"

export function modelSearchMatches(model: editor.ITextModel, path: string, relativePath: string, query: string, regex: boolean, caseSensitive: boolean, wholeWord: boolean, limit = CONTENT_SEARCH_DEFAULT_LIMIT): ContentMatch[] {
  const separators = wholeWord ? "`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?" + " \t\r\n" : null
  return model.findMatches(query, model.getFullModelRange(), regex, caseSensitive, separators, false, limit + 1).map(({ range }) => {
    const line = model.getLineContent(range.startLineNumber)
    const column = range.startColumn - 1
    const start = Math.max(0, column - 120)
    const end = Math.min(line.length, range.endColumn - 1 + 240)
    return { path, relativePath, line: range.startLineNumber, column: range.startColumn, text: line.slice(start, end), ranges: [{ start: column - start, end: range.endColumn - 1 - start }] }
  })
}

/** Keep model subscriptions across incoming batches; rescan only new models, edits or changed options. */
export function useLiveSearchResults(base: ContentSearchResult, query: string, regex: boolean, caseSensitive: boolean, wholeWord: boolean, limit = CONTENT_SEARCH_DEFAULT_LIMIT): ContentSearchResult {
  const key = JSON.stringify([query, regex, caseSensitive, wholeWord, limit])
  const [overlay, setOverlay] = useState<{ key: string; files: Map<string, ContentMatch[]> }>()
  const bindings = useRef(new Map<editor.ITextModel, { key: string; path: string; dispose: () => void }>())
  useEffect(() => {
    const current = bindings.current
    return () => { current.forEach(binding => binding.dispose()); current.clear() }
  }, [])
  useEffect(() => {
    const paths = new Map<string, string>()
    if (query) for (const match of base.matches) if (!paths.has(match.path)) paths.set(match.path, match.relativePath)
    const reconcile = () => {
      const models = getSearchEditorModels()?.getModels() ?? []
      const present = new Set(models)
      for (const [model, binding] of bindings.current) {
        if (binding.key !== key || !paths.has(binding.path) || !present.has(model)) { binding.dispose(); bindings.current.delete(model) }
      }
      for (const model of models) {
        const path = model.uri.fsPath, relativePath = paths.get(path)
        if (relativePath === undefined || model.isDisposed() || bindings.current.has(model)) continue
        let disposed = false, timer: ReturnType<typeof setTimeout> | undefined
        const update = () => {
          if (disposed || model.isDisposed()) return
          let matches: ContentMatch[]
          try { matches = modelSearchMatches(model, path, relativePath, query, regex, caseSensitive, wholeWord, limit) }
          catch { matches = [] }
          setOverlay(previous => {
            const files = new Map(previous?.key === key ? previous.files : [])
            files.set(path, matches)
            return { key, files }
          })
        }
        const content = model.onDidChangeContent(() => { clearTimeout(timer); timer = setTimeout(update, 250) })
        const disposing = model.onWillDispose(() => {
          bindings.current.get(model)?.dispose(); bindings.current.delete(model)
          setOverlay(previous => {
            if (previous?.key !== key || !previous.files.has(path)) return previous
            const files = new Map(previous.files); files.delete(path)
            return { key, files }
          })
        })
        bindings.current.set(model, { key, path, dispose: () => { disposed = true; clearTimeout(timer); content.dispose(); disposing.dispose() } })
        update()
      }
    }
    let created: { dispose(): void } | undefined
    const subscribe = () => {
      created?.dispose()
      created = getSearchEditorModels()?.onDidCreateModel(reconcile)
      reconcile()
    }
    const off = onSearchEditorModels(subscribe)
    subscribe()
    return () => { off(); created?.dispose() }
  }, [base.matches, query, regex, caseSensitive, wholeWord, limit, key])
  return useMemo(() => {
    if (overlay?.key !== key) return base
    const seen = new Set<string>(), matches: ContentMatch[] = []
    let truncated = base.truncated
    for (const match of base.matches) {
      const replacement = overlay.files.get(match.path)
      if (replacement && seen.has(match.path)) continue
      if (replacement) seen.add(match.path)
      for (const item of replacement ?? [match]) {
        if (matches.length === limit) { truncated = true; break }
        matches.push(item)
      }
      if (matches.length === limit && truncated) break
    }
    return { ...base, matches, truncated }
  }, [base, overlay, key, limit])
}
