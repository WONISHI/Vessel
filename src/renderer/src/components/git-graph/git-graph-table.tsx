import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { CSSProperties, MouseEvent, ReactNode } from "react"
import { ArrowDown, ArrowUp, GitBranch, Search, Tag, X } from "lucide-react"
import { GitCommitGraph } from "./git-commit-graph"
import { GRAPH_COLOURS } from "./graph-config"
import type { GraphLayout } from "./git-commit-graph"
import type { Graph } from "./upstream/graph"
import type { GitCommit } from "./upstream/types"
import { getBranchLabels, UNCOMMITTED } from "./upstream/support"
import "./styles.css"

interface Props {
  commits: readonly GitCommit[]
  head: string | null
  selectedHash?: string
  focusNonce?: number
  onSelect: (hash: string) => void
  onContextMenu?: (hash: string, event: MouseEvent) => void
}

/** Shared original-style list, with controlled selection and callbacks for host Git operations. */
export function GitGraphTable({ commits, head, selectedHash, focusNonce, onSelect, onContextMenu }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const engine = useRef<Graph | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [query, setQuery] = useState("")
  const normalized = query.toLocaleLowerCase()
  const matches = useMemo(() => normalized ? commits.filter(commit => [commit.hash, commit.message, commit.author, commit.email,
    ...commit.heads, ...commit.tags.map(tag => tag.name), ...commit.remotes.map(remote => remote.name)].some(value => value.toLocaleLowerCase().includes(normalized))).map(commit => commit.hash) : [], [commits, normalized])
  const currentMatch = matches.indexOf(selectedHash ?? "")
  const selectMatch = (offset: number) => { if (matches.length) { onSelect(matches[(currentMatch + offset + matches.length) % matches.length]); scrollTo(matches[(currentMatch + offset + matches.length) % matches.length]) } }
  const scrollTo = (hash: string) => { Array.from(root.current?.querySelectorAll<HTMLElement>("[data-commit-hash]") ?? []).find(row => row.dataset.commitHash === hash)?.scrollIntoView?.({ block: "nearest" }) }
  useLayoutEffect(() => { if (focusNonce && selectedHash) scrollTo(selectedHash) }, [selectedHash, focusNonce, commits])
  useLayoutEffect(() => { if (findOpen) searchInput.current?.focus() }, [findOpen])
  useEffect(() => {
    const host = root.current!
    const find = () => { setFindOpen(true); searchInput.current?.focus() }
    host.addEventListener("vessel:find-in-git-graph", find)
    return () => host.removeEventListener("vessel:find-in-git-graph", find)
  }, [])
  const layout = ({ width, colours, muted }: GraphLayout) => {
    root.current?.style.setProperty("--graph-width", `${width}px`)
    root.current?.querySelectorAll<HTMLElement>("[data-commit-id]").forEach((row, index) => {
      row.style.setProperty("--commit-colour", colours[index])
      row.classList.toggle("muted-commit", muted[index])
    })
  }
  const mark = (text: string) => {
    if (!normalized) return text
    const parts: ReactNode[] = []
    let start = 0
    let at = text.toLocaleLowerCase().indexOf(normalized)
    while (at >= 0) { parts.push(text.slice(start, at), <mark key={at}>{text.slice(at, at + query.length)}</mark>); start = at + query.length; at = text.toLocaleLowerCase().indexOf(normalized, start) }
    parts.push(text.slice(start))
    return parts
  }
  return <div ref={root} className="vessel-git-graph" aria-label="Git 提交历史" tabIndex={0}
    style={Object.fromEntries(GRAPH_COLOURS.map((colour, index) => [`--git-graph-color${index}`, colour])) as CSSProperties}
    onContextMenu={event => {
      const target = event.target as Element
      const index = target.closest<HTMLElement>("[data-commit-id]")?.dataset.commitId ?? target.closest<SVGElement>("circle[data-id]")?.dataset.id
      const commit = index === undefined ? undefined : commits[Number(index)]
      if (commit && commit.hash !== UNCOMMITTED) onContextMenu?.(commit.hash, event)
      else event.preventDefault()
    }} onKeyDown={event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") { event.preventDefault(); event.stopPropagation(); setFindOpen(true); searchInput.current?.focus(); return }
      if (event.key === "Escape" && findOpen) { event.preventDefault(); event.stopPropagation(); setFindOpen(false); setQuery(""); root.current?.focus(); return }
      if ((event.target as HTMLElement).closest("input")) return
      const current = commits.findIndex(commit => commit.hash === selectedHash)
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault(); event.stopPropagation()
        const next = event.metaKey || event.ctrlKey
          ? event.key === "ArrowUp" ? engine.current?.getFirstParentIndex(Math.max(0, current)) : engine.current?.getFirstChildIndex(Math.max(0, current))
          : current + (event.key === "ArrowDown" ? 1 : -1)
        if (next !== undefined && commits[next]) { onSelect(commits[next].hash); scrollTo(commits[next].hash) }
      }
    }}>
    {findOpen && <div className="graph-find" role="search" aria-label="查找提交">
      <Search size={14} /><input ref={searchInput} aria-label="搜索提交" placeholder="搜索提交、作者、分支或 Hash…" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); selectMatch(event.shiftKey ? -1 : 1) } }} />
      <span>{currentMatch + 1}/{matches.length}</span><button type="button" aria-label="上一个匹配提交" disabled={!matches.length} onClick={() => selectMatch(-1)}><ArrowUp size={14} /></button><button type="button" aria-label="下一个匹配提交" disabled={!matches.length} onClick={() => selectMatch(1)}><ArrowDown size={14} /></button><button type="button" aria-label="关闭提交搜索" onClick={() => { setFindOpen(false); setQuery("") }}><X size={14} /></button>
    </div>}
    <div className="graph-table-header graph-table-row"><span>提交图</span><span>提交信息</span><span>提交时间</span><span>作者</span><span>提交</span></div>
    <div className="graph-table-body">
      <GitCommitGraph commits={commits} head={head} engineRef={engine} fitToColumn onLayout={layout} onSelect={index => onSelect(commits[index].hash)} />
      {commits.map((commit, index) => {
        const refs = getBranchLabels(commit.heads, commit.remotes)
        const uncommitted = commit.hash === UNCOMMITTED
        return <button key={commit.hash} type="button" className="graph-table-row graph-commit-row" data-commit-id={index} data-commit-hash={commit.hash} aria-pressed={selectedHash === commit.hash} data-find-match={matches.includes(commit.hash) || undefined}
          onClick={() => { root.current?.focus({ preventScroll: true }); onSelect(commit.hash) }}>
          <span />
          <span className="graph-description">
            {refs.heads.map(ref => <span key={ref.name} className="graph-ref" title={ref.name}><GitBranch size={12} /><b>{mark(ref.name)}</b>{ref.remotes.map(remote => <i key={remote}>{mark(remote)}</i>)}</span>)}
            {refs.remotes.map(ref => <span key={ref.name} className="graph-ref remote-ref" title={ref.name}><GitBranch size={12} />{mark(ref.name)}</span>)}
            {commit.tags.map(tag => <span key={tag.name} className="graph-ref" title={tag.name}><Tag size={12} />{mark(tag.name)}</span>)}
            <span className={`graph-message ${uncommitted ? "font-semibold" : ""}`} title={commit.message}>{mark(commit.message)}</span>
          </span>
          <span title={new Date(commit.date * 1000).toLocaleString("zh-CN")}>{uncommitted ? "*" : new Date(commit.date * 1000).toLocaleString("zh-CN", { hour12: false })}</span>
          <span title={commit.email}>{mark(commit.author)}</span><span className="font-mono" title={commit.hash}>{uncommitted ? "*" : mark(commit.hash.slice(0, 8))}</span>
        </button>
      })}
    </div>
  </div>
}
