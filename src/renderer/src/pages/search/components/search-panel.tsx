import { VirtualResults } from "@/components/workspace-file-picker/virtual-results"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Checkbox } from "@/components/ui/checkbox"
import { Highlight } from "@/pages/search/components/highlight"
import { initialRoot } from "@/pages/search/components/index-shared"
import { useLiveSearchResults } from "@/pages/search/use-live-search-results"
import { useOpenSearchFiles } from "@/pages/search/use-open-search-files"
import { createSearchResultGrouper } from "@/pages/search/group-search-results"
import { createSearchRows } from "@/pages/search/search-result-rows"
import { clearEditorSearchHighlights, setEditorSearchHighlights } from "@/pages/search/editor-search-highlights"
import { replaceSearchResults } from "@/pages/search/replace-search-results"
import { FileThemeIcon } from "@/features/file-icons"
import { getFilePresentation } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/utils"
import type { ContentMatch, ContentSearchResult } from "@vessel/type"
import { CONTENT_SEARCH_DEFAULT_LIMIT, CONTENT_SEARCH_MAX_LIMIT } from "@vessel/type"
import { ChevronDown, Ellipsis, File, FolderOpen, ListX, LoaderCircle, RefreshCw, ReplaceAll, Search, X } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"

/** Renders the search panel component. */
export function SearchPanel({
  selected,
  onSelect,
  onClose,
  root: propRoot,
  onRootChange,
  allowChangeFolder = true,
  title = "全局搜索"
}: {
  selected?: ContentMatch | null
  onSelect: (match: ContentMatch) => void
  onClose?: () => void
  root?: string
  onRootChange?: (root: string) => void
  allowChangeFolder?: boolean
  title?: string
}) {
  const [internalRoot, setInternalRoot] = useState(initialRoot)
  const root = propRoot !== undefined ? propRoot : internalRoot
  const openFiles = useOpenSearchFiles(root)

  /** Sets root. */
  const setRoot = (next: string) => {
    setInternalRoot(next)
    onRootChange?.(next)
  }

  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState("")
  const [replacement, setReplacement] = useState("")
  const [showFilters, setShowFilters] = useState(false)
  const filtersId = useId()
  const [replacing, setReplacing] = useState(false)
  const [replacementMessage, setReplacementMessage] = useState("")
  const [refresh, setRefresh] = useState(0)
  const [cleared, setCleared] = useState<ContentSearchResult>()
  const [scope, setScope] = useState("")
  const [include, setInclude] = useState("")
  const [exclude, setExclude] = useState("")
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [regex, setRegex] = useState(false)
  const [includeIgnored, setIncludeIgnored] = useState(false)
  const [maxResults, setMaxResults] = useState(CONTENT_SEARCH_DEFAULT_LIMIT)
  const [searchResult, setResult] = useState<ContentSearchResult>({ matches: [], truncated: false })
  const liveResult = useLiveSearchResults(searchResult, { root, query, paths: scope.split(/[,，\n]/).map(path => path.trim()).filter(Boolean), include, exclude, caseSensitive, wholeWord, regex, includeIgnored, maxResults })
  const searchKey = JSON.stringify([root, query, scope, include, exclude, caseSensitive, wholeWord, regex, includeIgnored, maxResults, openFiles])
  const [dismissed, setDismissed] = useState<{ base: string; paths: Set<string> }>()
  const result = useMemo(() => cleared === searchResult ? cleared : dismissed?.base === searchKey
    ? { ...liveResult, matches: liveResult.matches.filter(match => !dismissed.paths.has(match.path)) }
    : liveResult, [liveResult, searchKey, dismissed, cleared, searchResult])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const sequence = useRef(0)
  const cancelSearch = useRef<(() => void) | undefined>(undefined)
  const [activeSearch, setActiveSearch] = useState({ key: searchKey, refresh })
  // A new query must never briefly display the previous query's counts or clickable rows.
  if (activeSearch.key !== searchKey || activeSearch.refresh !== refresh) {
    setActiveSearch({ key: searchKey, refresh })
    setDismissed(previous => previous?.base === searchKey ? previous : undefined)
    setResult({ matches: [], truncated: false })
    setError("")
    setBusy(Boolean(root && query))
  }

  useEffect(() => {
    const request = ++sequence.current
    window.electronAPI.cancelContentSearch()
    if (!root || !query) {
      return () => { ++sequence.current }
    }
    const requestId = crypto.randomUUID()
    let chunks: ContentMatch[][] = []
    let progressTimer: ReturnType<typeof setTimeout> | undefined
    const flushProgress = () => {
      clearTimeout(progressTimer)
      progressTimer = undefined
      if (sequence.current !== request || !chunks.length) return
      const matches = chunks.flat()
      chunks = []
      setResult(previous => ({ ...previous, matches: previous.matches.concat(matches) }))
    }
    const off = typeof window.electronAPI.onContentSearchProgress === "function" ? window.electronAPI.onContentSearchProgress(progress => {
      if (sequence.current !== request || progress.requestId !== requestId) return
      chunks.push(progress.matches)
      progressTimer ??= setTimeout(flushProgress, 100)
    }) : undefined
    const timer = setTimeout(() => {
      void window.electronAPI
        .searchContent({ requestId: off ? requestId : undefined, root, query, paths: scope.split(/[,，\n]/).map((path) => path.trim()).filter(Boolean), openFiles, include, exclude, caseSensitive, wholeWord, regex, includeIgnored, maxResults })
        .then(
          (value) => {
            if (sequence.current === request) {
              if (off) { flushProgress(); setResult(previous => ({ ...previous, truncated: value.truncated })) }
              else setResult(value)
            }
          },
          (reason) => {
            if (sequence.current === request) setError(String(reason))
          }
        )
        .finally(() => {
          if (sequence.current === request) setBusy(false)
        })
    }, 250)
    let disposed = false
    const dispose = () => {
      if (disposed) return
      disposed = true
      ++sequence.current
      clearTimeout(timer)
      clearTimeout(progressTimer)
      chunks = []
      off?.()
      window.electronAPI.cancelContentSearch()
    }
    cancelSearch.current = dispose
    return () => {
      dispose()
      if (cancelSearch.current === dispose) cancelSearch.current = undefined
    }
  }, [root, query, scope, include, exclude, caseSensitive, wholeWord, regex, includeIgnored, maxResults, openFiles, refresh, searchKey])

  const [groupResults] = useState(createSearchResultGrouper)
  const groups = useMemo(() => groupResults(result.matches), [result.matches, groupResults])
  const clearResults = () => {
    cancelSearch.current?.()
    const empty = { matches: [], truncated: false }
    setResult(empty)
    setDismissed(undefined)
    setCollapsed(new Set())
    setBusy(false)
    setError("")
    setReplacementMessage("")
    setCleared(empty)
  }
  const refreshResults = () => {
    setDismissed(undefined)
    setReplacementMessage("")
    setRefresh(value => value + 1)
  }
  const replaceAll = async () => {
    if (busy || replacing || !query || !groups.length) return
    setReplacing(true)
    setReplacementMessage("")
    setError("")
    try {
      await replaceSearchResults(root, groups, replacement, query, regex, caseSensitive)
      setReplacementMessage(`已替换 ${result.matches.length} 处匹配 · ${groups.length} 个文件`)
      setRefresh(value => value + 1)
    } catch (reason) { setError(String(reason)) }
    finally { setReplacing(false) }
  }
  const highlightOwner = useRef(Symbol("workspace-search"))
  useEffect(() => {
    const owner = highlightOwner.current
    return () => clearEditorSearchHighlights(owner)
  }, [])
  useEffect(() => {
    setEditorSearchHighlights(highlightOwner.current, { query, regex, caseSensitive, wholeWord, paths: new Set(groups.map(([path]) => path)), selected })
  }, [groups, query, regex, caseSensitive, wholeWord, selected])

  const [buildRows] = useState(createSearchRows)
  const rows = useMemo(() => buildRows(groups, collapsed), [groups, collapsed, buildRows])

  return (
    <aside className="vessel-search-sidebar flex h-full min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between px-3.5">
        <h1 className="text-xs font-bold text-stone-500">{title}</h1>
        <span className="flex items-center gap-1">
          {allowChangeFolder && (
            <button
              aria-label="选择搜索文件夹"
              disabled={replacing}
              data-title={root || "选择搜索文件夹"}
              className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900"
              onClick={() => {
                void window.electronAPI.pickSearchFolder().then((path) => {
                  if (path) { setRoot(path); setScope("") }
                }).catch((reason) => setError(String(reason)))
              }}
            ><FolderOpen size={14} /></button>
          )}
          <button type="button" aria-label="刷新搜索" data-title="刷新搜索" disabled={replacing || !root || !query} onClick={refreshResults} className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-40 disabled:cursor-not-allowed">
            <RefreshCw size={14} className={busy ? "animate-spin text-green-600" : undefined} />
          </button>
          <button type="button" aria-label="清除搜索结果" data-title="清除搜索结果" disabled={replacing || (!busy && !searchResult.matches.length && !error)} onClick={clearResults} className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-40 disabled:cursor-not-allowed">
            <ListX size={14} />
          </button>
          {onClose && (
            <button
              aria-label="关闭搜索"
              disabled={replacing}
              data-title="关闭搜索并返回文件列表"
              onClick={onClose}
              className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900"
            >
              <X size={14} />
            </button>
          )}
        </span>
      </header>
      <div className="search-input-row">
        <Search size={15} />
        <input
          autoFocus
          aria-label="搜索文件内容"
          disabled={replacing}
          placeholder="搜索文件内容…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {(
          [
            ["Aa", "区分大小写", caseSensitive, setCaseSensitive],
            ["ab", "全词匹配", wholeWord, setWholeWord],
            [".*", "正则表达式", regex, setRegex]
          ] as const
        ).map(([label, title, active, change]) => (
          <button
            key={title}
            disabled={replacing}
            data-title={title}
            aria-label={title}
            aria-pressed={active}
            className={active ? "selected" : ""}
            onClick={() => change(!active)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="search-input-row search-replace-row">
        <input aria-label="替换内容" placeholder="替换内容…" value={replacement} disabled={replacing} onChange={event => { setReplacement(event.target.value); setReplacementMessage("") }} />
        <button type="button" aria-label="全部替换" data-title="全部替换" disabled={busy || replacing || !query || !groups.length} onClick={() => void replaceAll()}>
          {replacing ? <LoaderCircle size={15} className="animate-spin" /> : <ReplaceAll size={15} />}
        </button>
        <button type="button" aria-label="更多搜索选项" data-title={showFilters ? "收起搜索选项" : "更多搜索选项"} aria-expanded={showFilters} aria-controls={filtersId} className={showFilters ? "selected" : ""} onClick={() => setShowFilters(value => !value)}><Ellipsis size={15} /></button>
      </div>
      <div className="mx-3 mb-2 space-y-2">
        {showFilters && <div id={filtersId} className="space-y-2">
          <input
            className="search-filter"
            aria-label="搜索范围"
            disabled={replacing}
            placeholder="搜索范围，如 src/pages, README.md"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
          />
          <input
            className="search-filter"
            aria-label="包含文件"
            disabled={replacing}
            placeholder="包含文件，如 *.ts, *.md"
            value={include}
            onChange={(event) => setInclude(event.target.value)}
          />
          <input
            className="search-filter"
            aria-label="排除文件"
            disabled={replacing}
            placeholder="排除文件，如 **/node_modules/**"
            value={exclude}
            onChange={(event) => setExclude(event.target.value)}
          />
          <label className="flex items-center gap-2 text-[11px] text-stone-500">
            结果上限
            <input className="search-filter min-w-0 flex-1" type="number" aria-label="搜索结果上限" min={1} max={CONTENT_SEARCH_MAX_LIMIT} value={maxResults} disabled={replacing} onChange={event => {
              const value = event.target.valueAsNumber
              if (Number.isInteger(value) && value > 0 && value <= CONTENT_SEARCH_MAX_LIMIT) setMaxResults(value)
            }} />
          </label>
        </div>}
        <label className="flex items-center gap-2 text-[11px] text-stone-500">
          <Checkbox
            aria-label="包含被忽略文件"
            disabled={replacing}
            checked={includeIgnored}
            data-title="勾选后与 VS Code“已禁用排除设置和忽略文件”一致"
            onCheckedChange={(checked) => setIncludeIgnored(checked === true)}
          />
          包含被忽略文件
        </label>
        <p className="text-[11px] text-stone-400">{includeIgnored ? "已禁用排除设置和忽略文件" : "已启用排除设置和忽略文件"}</p>
      </div>
      {replacementMessage && <p role="status" className="px-3 pb-2 text-[11px] text-green-600">{replacementMessage}</p>}
      <div
        role="status"
        className="px-3 pb-2 text-[11px] text-stone-400"
      >
        {`${result.matches.length} 处匹配 · ${groups.length} 个文件${replacing ? " · 替换中…" : busy ? " · 搜索中…" : ""}`}
        {result.truncated && `（仅显示结果子集；请缩小范围或在更多选项中调整上限。磁盘搜索及每个已打开文件各限 ${maxResults} 处）`}
      </div>
      {error && (
        <p
          role="alert"
          className="px-3 pb-2 text-xs text-red-600"
        >
          {error}
        </p>
      )}
      <ScrollArea className="min-h-0 flex-1" viewportRef={setViewport}>
        <div className="search-results min-w-0 px-2 pb-3">
          <VirtualResults
            items={rows}
            viewport={viewport}
            getKey={row => row.key}
            renderRow={row => row.kind === "file" ? (
              <div className="group/search-file relative">
              <button type="button" aria-expanded={!collapsed.has(row.path)} onClick={() => setCollapsed(previous => {
                const next = new Set(previous)
                if (next.has(row.path)) next.delete(row.path)
                else next.add(row.path)
                return next
              })} className="search-file-heading flex h-[30px] min-w-0 max-w-full w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs transition-[padding] duration-150 motion-reduce:transition-none group-hover/search-file:pr-8 group-focus-within/search-file:pr-8 hover:bg-[#f0efed]">
                <ChevronDown className={`size-3 shrink-0 text-stone-400 ${collapsed.has(row.path) ? "-rotate-90" : ""}`} />
                <FileThemeIcon name={row.path} className="size-3.5 shrink-0 object-contain" fallback={<File data-tree-icon="file" className={`size-3.5 shrink-0 ${getFilePresentation(row.path).color}`} />} />
                <span className="flex min-w-0 flex-1 items-baseline gap-2" data-title={row.matches[0].relativePath} data-title-side="right">
                  <span className="max-w-[60%] shrink-0 truncate">{row.path.split(/[\\/]/).pop()}</span>
                  <span className="min-w-0 flex-1 truncate text-[10px] text-stone-400">{row.matches[0].relativePath}</span>
                </span>
                <span className="search-match-count shrink-0 text-[10px]" aria-label={`${row.matches.length} 处匹配`}>{row.matches.length}</span>
              </button>
              <button
                type="button"
                disabled={replacing}
                aria-label={`从搜索结果中移除 ${row.matches[0].relativePath}`}
                className="pointer-events-none absolute right-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-stone-500 opacity-0 hover:bg-stone-200 focus-visible:outline focus-visible:outline-2 group-hover/search-file:pointer-events-auto group-hover/search-file:opacity-100 group-focus-within/search-file:pointer-events-auto group-focus-within/search-file:opacity-100"
                onClick={() => setDismissed(previous => {
                  const paths = new Set(previous?.base === searchKey ? previous.paths : [])
                  paths.add(row.path)
                  return { base: searchKey, paths }
                })}
              ><X className="size-3.5" /></button>
              </div>
            ) : (
              <button type="button" data-title={row.match.text} data-title-side="right" className={`search-match h-[30px] ${selected === row.match ? "active" : ""}`} onClick={() => onSelect(row.match)}>
                <span className="w-7 shrink-0 text-right font-mono text-[10px] text-stone-400">{row.match.line}</span>
                <span className="min-w-0 flex-1 overflow-hidden"><Highlight match={row.match} /></span>
              </button>
            )}
          />
          {!busy && query && root && !groups.length && !error && <p className="p-3 text-xs text-stone-400">{cleared === searchResult ? "搜索结果已清除" : "没有匹配的文本内容"}</p>}
        </div>
      </ScrollArea>
    </aside>
  )
}
