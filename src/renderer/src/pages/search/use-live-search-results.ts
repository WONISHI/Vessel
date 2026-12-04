import { useEffect, useMemo, useRef, useState } from "react"
import { CONTENT_SEARCH_DEFAULT_LIMIT, type ContentMatch, type ContentSearchOptions, type ContentSearchResult } from "@vessel/type"
import { parseIgnoredPatterns } from "@vessel/utils/settings"
import type { editor } from "monaco-editor"
import { getSearchEditorModels, onSearchEditorModels } from "./editor-models"
import { createModelSearchScope } from "./model-search-scope"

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

type ModelResult = { matches: ContentMatch[]; truncated: boolean }
/** VS Code searches open models separately from ripgrep, with a per-model budget.
 * The merged count may exceed the disk budget: never cap it a second time.
 * An empty model result must also replace disk hits (unsaved deletion of a match).
 * Reference: vscode/src/vs/workbench/services/search/common/searchService.ts getOpenEditorResults.
 */
export function useLiveSearchResults(base: ContentSearchResult, options: ContentSearchOptions): ContentSearchResult {
  const { query, regex = false, caseSensitive = false, wholeWord = false, maxResults: limit = CONTENT_SEARCH_DEFAULT_LIMIT } = options
  const [ignored, setIgnored] = useState<string[]>([])
  const key = JSON.stringify([options.root, options.paths, options.include, options.exclude, options.includeIgnored, query, regex, caseSensitive, wholeWord, limit, options.includeIgnored ? [] : ignored])
  useEffect(() => {
    let active = true
    const read = () => { void window.electronAPI?.getSettings?.().then(settings => {
      if (active) {
        const next = parseIgnoredPatterns(settings.ignoredFiles ?? "")
        setIgnored(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
      }
    }).catch(() => undefined) }
    read()
    window.addEventListener("vessel:settings-saved", read)
    return () => { active = false; window.removeEventListener("vessel:settings-saved", read) }
  }, [])
  const scope = useMemo(() => createModelSearchScope(options, options.includeIgnored ? [] : [".git", ...ignored]), [key, ignored])
  const [overlay, setOverlay] = useState<{ key: string; files: Map<string, ModelResult> }>()
  const bindings = useRef(new Map<editor.ITextModel, { key: string; path: string; dispose: () => void }>())
  useEffect(() => {
    const current = bindings.current
    return () => { current.forEach(binding => binding.dispose()); current.clear() }
  }, [])
  // Deliberately independent of disk batches: models outside the capped disk subset still count,
  // and incoming progress must not repeatedly scan models or rebuild subscriptions.
  useEffect(() => {
    bindings.current.forEach(binding => binding.dispose())
    bindings.current.clear()
    const reconcile = () => {
      const models = query ? getSearchEditorModels()?.getModels() ?? [] : []
      const present = new Set(models)
      for (const [model, binding] of bindings.current) {
        if (!present.has(model) || model.isDisposed()) {
          binding.dispose(); bindings.current.delete(model)
          setOverlay(previous => {
            if (previous?.key !== key) return previous
            const files = new Map(previous.files); files.delete(binding.path)
            return { key, files }
          })
        }
      }
      for (const model of models) {
        const path = model.uri.fsPath
        const relativePath = model.uri.scheme && model.uri.scheme !== "file" ? undefined : scope(path)
        if (relativePath === undefined || model.isDisposed() || bindings.current.has(model)) continue
        let disposed = false, timer: ReturnType<typeof setTimeout> | undefined
        const update = () => {
          if (disposed || model.isDisposed()) return
          let matches: ContentMatch[]
          try { matches = modelSearchMatches(model, path, relativePath, query, regex, caseSensitive, wholeWord, limit) }
          catch { matches = [] }
          setOverlay(previous => {
            const files = new Map(previous?.key === key ? previous.files : [])
            files.set(path, { matches: matches.slice(0, limit), truncated: matches.length > limit })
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
  }, [query, regex, caseSensitive, wholeWord, limit, key, scope])
  return useMemo(() => {
    if (overlay?.key !== key) return base
    const matches: ContentMatch[] = []
    let truncated = base.truncated
    for (const result of overlay.files.values()) {
      for (const match of result.matches) matches.push(match)
      truncated ||= result.truncated
      // Match VS Code: once a model exceeds its own limit, stop collecting later models.
      if (result.truncated) break
    }
    // Only models actually collected before the limit replace their corresponding disk files.
    const covered = new Set(matches.map(match => match.path))
    for (const [path, result] of overlay.files) {
      if (!result.matches.length) covered.add(path)
      if (result.truncated) break
    }
    for (const match of base.matches) if (!covered.has(match.path)) matches.push(match)
    return { ...base, matches, truncated }
  }, [base, overlay, key])
}
