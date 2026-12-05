import { Component, Suspense, useMemo, useState, type ReactNode } from "react"
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu"
import { GitCommitContextMenu } from "./git-commit-context-menu"
import { HistoryLoadMore } from "./history-load-more"
import { HISTORY_DIAGRAM_PAGE_SIZE } from "./history-diagram-data"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { useDarkAppearance } from "@/hooks/use-dark-appearance"
import type { GitPageModel } from "../hooks/use-git-page"
import { useFitHistoryDiagram } from "./use-fit-history-diagram"
import { ScrollArea } from "@/components/ui/scroll-area"

const Gitgraph = lazyWithRetry(() => import("./history-gitgraph-react"))
const Mermaid = lazyWithRetry(() => import("./history-mermaid"))
class DiagramBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: "" }
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
  render() {
    return this.state.error ? (
      <p
        role="alert"
        className="p-4 text-xs text-red-600"
      >
        提交树绘制失败，可切换回默认样式。{this.state.error}
      </p>
    ) : (
      this.props.children
    )
  }
}

/** Append history in batches near each renderer’s scroll boundary. */
export default function GitHistoryDiagram({ g, kind }: { g: GitPageModel; kind: "gitgraph" | "mermaid" }) {
  const dark = useDarkAppearance()
  const viewport = useFitHistoryDiagram(kind === "mermaid")
  const pageSize = kind === "mermaid" ? 20 : HISTORY_DIAGRAM_PAGE_SIZE
  const { commits, selectedCommitIndex, setSelectedCommitIndex } = g
  const scope = JSON.stringify([kind, g.repoPath, g.historyScope, g.branches.current, commits[0]?.hash])
  const [batch, setBatch] = useState({ scope, count: pageSize })
  if (batch.scope !== scope) setBatch({ scope, count: pageSize })
  const visibleCount = Math.max(batch.scope === scope ? batch.count : pageSize, Math.ceil((selectedCommitIndex + 1) / pageSize) * pageSize)
  const page = useMemo(() => ({ start: 0, commits: commits.slice(0, visibleCount) }), [commits, visibleCount])
  const appendHistory = () => {
    if (g.loading || g.historyLoading) return
    setBatch({ scope, count: visibleCount + pageSize })
    if (page.commits.length >= commits.length) void g.loadMoreHistory()
  }
  const moreHistory = <HistoryLoadMore
    loaded={kind === "gitgraph" ? page.commits.length : commits.length}
    total={g.commitTotal}
    loading={g.historyLoading}
    failed={g.historyFailed && page.commits.length >= commits.length}
    paused={g.loading || (kind === "mermaid" && page.start + page.commits.length < commits.length)}
    onLoad={kind === "gitgraph" ? appendHistory : () => { void g.loadMoreHistory() }}
  />
  const indices = useMemo(() => new Map(commits.map((commit, index) => [commit.hash, index])), [commits])
  const [contextHash, setContextHash] = useState<string>()
  const contextIndex = contextHash ? indices.get(contextHash) : undefined
  const Renderer = kind === "gitgraph" ? Gitgraph : Mermaid
  const GraphViewport = kind === "gitgraph" ? ScrollArea : "div"
  const selectNode = (target: EventTarget | null) => {
    const node = target instanceof Element ? target.closest<HTMLElement>("[data-commit-hash]") : null
    const index = node?.dataset.commitHash ? indices.get(node.dataset.commitHash) : undefined
    if (index !== undefined) setSelectedCommitIndex(index)
    return node?.dataset.commitHash
  }
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            className="history-diagram-layout min-h-0 flex-1"
            onClick={(event) => {
              selectNode(event.target)
            }}
            onKeyDown={(event) => {
              if ((event.key === "Enter" || event.key === " ") && selectNode(event.target)) event.preventDefault()
            }}
            onContextMenuCapture={(event) => {
              const hash = selectNode(event.target)
              if (hash) setContextHash(hash)
              else event.preventDefault()
            }}
          >
            <GraphViewport ref={viewport} className={`history-diagram-graph min-h-0 min-w-0 ${kind === "mermaid" ? "history-diagram-fit" : "history-diagram-table-scroll"}`}
              onScroll={kind === "mermaid" ? (event) => {
                const element = event.currentTarget
                if (!g.historyFailed && page.commits.length < g.commitTotal && element.scrollWidth > element.clientWidth && element.scrollLeft + element.clientWidth >= element.scrollWidth - 320) appendHistory()
              } : undefined}>
              {commits.length ? (
                <DiagramBoundary key={`${kind}:${page.start}`}>
                  <Suspense
                    fallback={
                      <p
                        role="status"
                        className="p-4 text-xs text-stone-500"
                      >
                        正在加载提交树…
                      </p>
                    }
                  >
                    <Renderer
                      commits={page.commits}
                      currentBranch={g.branches.current}
                      selectedHash={commits[selectedCommitIndex]?.hash}
                      dark={dark}
                    />
                  </Suspense>
                </DiagramBoundary>
              ) : (
                <p className="p-6 text-xs text-stone-500">暂无提交记录</p>
              )}
              {kind === "gitgraph" && moreHistory}
            </GraphViewport>
            {kind === "mermaid" && <div className="flex shrink-0 items-center justify-center gap-3 border-t border-stone-200 px-3 py-2 text-xs text-stone-400">
              <span role="status">已展示 {page.commits.length} / {g.commitTotal} 条{g.historyLoading ? " · 加载中…" : ""}</span>
              {page.commits.length < g.commitTotal && <button type="button" disabled={g.loading || g.historyLoading} className="rounded px-3 py-1 text-green-600 disabled:opacity-50" onClick={appendHistory}>{g.historyFailed ? "加载失败，点击重试" : "加载更早记录"}</button>}
            </div>}
          </div>
        </ContextMenuTrigger>
        {contextIndex !== undefined && (
          <GitCommitContextMenu
            g={g}
            c={commits[contextIndex]}
            idx={contextIndex}
          />
        )}
      </ContextMenu>
    </>
  )
}
