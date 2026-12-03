import { useContext, useEffect, useRef, useState } from "react"
import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import { Eye, FileClock, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable-panels"
import { ScrollArea } from "@/components/ui/scroll-area"
import { DiffViewer } from "./diff-viewer"
import { GitPageDialog, GitPageDialogContent } from "./git-page-dialog"
import { GitHistoryFileTree } from "./git-history-file-tree"
import type { GitFileHistoryCommit } from "@vessel/type/git"
import type { GitPageModel } from "../hooks/use-git-page"
import { cleanGitErrorMessage } from "../utils"
import { getGitViewState, useGitViewState } from "../view-state"

type Page = { path: string; commits: GitFileHistoryCommit[]; hasMore: boolean; loading: boolean; error: string }

/** A project file tree beside its chronological, file-specific commit table. */
export function GitFileHistoryPanel({ g }: { g: GitPageModel }) {
  const visible = useContext(WorkspaceVisible)
  const [view, setView] = useGitViewState(g.repoPath, "fileHistory")
  const [refresh, setRefresh] = useState(0)
  const [page, setPage] = useState<Page>({ path: "", commits: [], hasMore: false, loading: false, error: "" })
  const generation = useRef(0)
  const pending = useRef(false)
  const [diff, setDiff] = useState<{ commit: GitFileHistoryCommit; text: string; loading: boolean; error: string }>()
  const diffRequest = useRef(0)
  useEffect(() => () => { diffRequest.current++ }, [])
  useEffect(() => {
    const changed = () => setRefresh(previous => previous + 1)
    window.addEventListener("vessel:git-changed", changed)
    return () => window.removeEventListener("vessel:git-changed", changed)
  }, [])
  useEffect(() => {
    const version = ++generation.current
    const path = view.path
    pending.current = false
    if (!path) return
    let cancelled = false
    // Defer the request so an immediately superseded file selection does not start work.
    void Promise.resolve().then(async () => {
      if (cancelled) return
      pending.current = true
      setPage({ path, commits: [], hasMore: false, loading: true, error: "" })
      const restoreCount = getGitViewState(g.repoPath).fileHistory.loaded
      let commits: GitFileHistoryCommit[] = [], hasMore = true
      do {
        const result = await window.electronAPI.git.getFileHistory(g.repoPath, path, 100, commits.length)
        if (cancelled) return
        const next = result.commits.filter(commit => !commits.some(existing => existing.hash === commit.hash))
        commits = [...commits, ...next]
        hasMore = result.hasMore && next.length > 0
      } while (hasMore && commits.length < restoreCount)
      setPage({ path, commits, hasMore, loading: false, error: "" })
      setView(previous => previous.path !== path ? previous : { ...previous, loaded: Math.max(100, commits.length), selected: commits.some(commit => commit.hash === previous.selected) ? previous.selected : commits[0]?.hash })
    }).catch(error => {
      if (!cancelled) setPage({ path, commits: [], hasMore: false, loading: false, error: cleanGitErrorMessage(error) })
    }).finally(() => { if (!cancelled) pending.current = false })
    return () => { cancelled = true; if (generation.current === version) generation.current++ }
  }, [g.repoPath, g.branches.current, view.path, refresh, setView])
  const current = page.path === view.path ? page : undefined
  const loadMore = async () => {
    if (!current || !current.hasMore || pending.current) return
    const version = generation.current
    pending.current = true
    setPage(previous => ({ ...previous, loading: true, error: "" }))
    try {
      const result = await window.electronAPI.git.getFileHistory(g.repoPath, view.path, 100, current.commits.length)
      if (version !== generation.current) return
      const next = result.commits.filter(commit => !current.commits.some(existing => existing.hash === commit.hash))
      const commits = [...current.commits, ...next]
      setPage({ path: view.path, commits, hasMore: result.hasMore && next.length > 0, loading: false, error: "" })
      setView(previous => ({ ...previous, loaded: Math.max(100, commits.length) }))
    } catch (error) {
      if (version === generation.current) setPage(previous => ({ ...previous, loading: false, error: cleanGitErrorMessage(error) }))
    } finally { if (version === generation.current) pending.current = false }
  }
  const showDiff = async (commit: GitFileHistoryCommit) => {
    const version = ++diffRequest.current
    setView(previous => ({ ...previous, selected: commit.hash }))
    setDiff({ commit, text: "", loading: true, error: "" })
    try {
      const result = await window.electronAPI.git.getDiff(g.repoPath, commit.path, false, commit.hash)
      if (version === diffRequest.current) setDiff({ commit, text: result.diff, loading: false, error: "" })
    } catch (error) {
      if (version === diffRequest.current) setDiff({ commit, text: "", loading: false, error: cleanGitErrorMessage(error) })
    }
  }
  const selected = current?.commits.find(commit => commit.hash === view.selected)
  const relativePath = view.path.replace(/\\/g, "/").replace(g.repoPath.replace(/\\/g, "/").replace(/\/$/, "") + "/", "")
  return <>
    <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
      <ResizablePanel id="git-file-history-tree" defaultSize="30%" minSize="220px" maxSize="60%" className="flex min-h-0 min-w-0 flex-col">
        <div className="git-history-toolbar flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3 text-xs">
          <span className="truncate font-medium" data-title={g.repoPath}>{g.repoPath.replace(/[\\/]+$/, "").split(/[\\/]/).pop()}</span>
          <span className="shrink-0 text-stone-400">项目文件</span>
        </div>
        <GitHistoryFileTree root={g.repoPath} selected={view.path} expanded={view.expanded} refresh={refresh}
          onExpand={(path, open) => setView(previous => ({ ...previous, expanded: open ? [...new Set([...previous.expanded, path])] : previous.expanded.filter(item => item !== path) }))}
          onSelect={path => {
            diffRequest.current++
            setDiff(undefined)
            setView(previous => previous.path === path ? previous : { ...previous, path, selected: undefined, loaded: 100 })
          }} />
      </ResizablePanel>
      <ResizableHandle aria-label="调整文件树与文件历史宽度" />
      <ResizablePanel id="git-file-history-commits" defaultSize="70%" minSize="35%" className="flex min-h-0 min-w-0 flex-col">
        <div className="git-history-toolbar flex h-10 shrink-0 items-center gap-2 border-b px-3 text-xs">
          <FileClock className="size-4 shrink-0 text-stone-500" />
          <span className="min-w-0 flex-1 truncate font-medium" data-title={view.path}>{relativePath || "文件提交历史"}</span>
          <span className="shrink-0 text-stone-400">{g.branches.current || "当前分支"} · 最新在前</span>
          <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={!selected} onClick={() => { if (selected) void showDiff(selected) }}><Eye className="size-3.5" />查看差异</Button>
          <Button variant="ghost" size="icon" className="size-7" aria-label="刷新文件历史" onClick={() => setRefresh(previous => previous + 1)}><RefreshCw className={`size-3.5 ${current?.loading ? "animate-spin" : ""}`} /></Button>
        </div>
        {!view.path ? <p className="p-8 text-center text-xs text-stone-400">选择左侧文件，查看它的提交历史</p> : <ScrollArea horizontal className="min-h-0 flex-1">
          <table aria-label="文件提交历史" className="w-full min-w-[800px] border-collapse text-left text-xs">
            <thead className="git-history-table-header sticky top-0 z-10 bg-stone-50 text-stone-500"><tr className="border-b">
              <th scope="col" className="w-44 whitespace-nowrap px-3 py-2 font-normal">提交时间</th>
              <th scope="col" className="w-24 px-3 py-2 font-normal">Hash</th>
              <th scope="col" className="w-28 px-3 py-2 font-normal">提交人</th>
              <th scope="col" className="px-3 py-2 font-normal">提交信息</th>
              <th scope="col" className="w-28 whitespace-nowrap px-3 py-2 text-right font-normal">增删行数</th>
            </tr></thead>
            <tbody>{current?.commits.map(commit => <tr key={commit.hash} tabIndex={0} aria-selected={view.selected === commit.hash} data-git-history-selected={view.selected === commit.hash}
              onClick={() => setView(previous => ({ ...previous, selected: commit.hash }))}
              onKeyDown={event => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setView(previous => ({ ...previous, selected: commit.hash })) } }}
              onDoubleClick={() => void showDiff(commit)}
              className={`cursor-pointer border-b border-stone-100 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-green-600 ${view.selected === commit.hash ? "bg-blue-50" : "hover:bg-stone-50"}`}>
              <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-stone-500"><time dateTime={new Date(commit.timestamp).toISOString()}>{commit.date}</time></td>
              <td className="px-3 py-2.5 font-mono text-stone-500"><button type="button" className="hover:underline" data-title={`${commit.hash}；点击复制`} onClick={event => { event.stopPropagation(); void g.copyToClipboard(commit.hash, "提交 SHA-1") }}>{commit.shortHash}</button></td>
              <td className="max-w-40 truncate px-3 py-2.5 text-stone-600" data-title={`${commit.author} <${commit.email}>`}>{commit.author}</td>
              <td className="px-3 py-2.5 text-stone-700"><div className="min-w-56 whitespace-pre-wrap break-words" data-title={commit.oldPath ? `${commit.oldPath} → ${commit.path}` : undefined}>{commit.message}</div></td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">{commit.additions === null || commit.deletions === null ? <span className="text-stone-400">二进制</span> : <span data-git-line-stats className="inline-flex gap-3"><span className="text-green-600">+{commit.additions}</span><span className="text-red-600 dark:text-red-400">−{commit.deletions}</span></span>}</td>
            </tr>)}</tbody>
          </table>
          {(!current || (current.loading && !current.commits.length)) && <p role="status" className="p-8 text-center text-xs text-stone-400">正在加载文件历史…</p>}
          {current?.error && <div role="alert" className="flex items-center justify-center gap-2 p-4 text-xs text-red-600"><span>{current.error}</span><Button variant="ghost" size="sm" onClick={() => { if (current.commits.length) void loadMore(); else setRefresh(previous => previous + 1) }}>重试</Button></div>}
          {current && !current.loading && !current.error && !current.commits.length && <p role="status" className="p-8 text-center text-xs text-stone-400">此文件暂无提交记录（可能尚未提交）</p>}
          {!!current?.commits.length && <div className="flex items-center justify-center gap-3 p-3 text-xs text-stone-400"><span>已加载 {current.commits.length} 条记录</span>{current.hasMore && <Button variant="ghost" size="sm" disabled={current.loading} onClick={() => void loadMore()}>{current.loading ? "加载中…" : "加载更多"}</Button>}</div>}
        </ScrollArea>}
      </ResizablePanel>
    </ResizablePanelGroup>
    {diff && visible && <GitPageDialog open onOpenChange={open => { if (!open) { diffRequest.current++; setDiff(undefined) } }}>
      <GitPageDialogContent className="vessel-git-page flex h-[80vh] max-w-[90vw] min-h-0 flex-col gap-2 overflow-hidden p-4">
        <DialogTitle className="pr-8 text-sm">{relativePath} · {diff.commit.shortHash}</DialogTitle>
        <DialogDescription className="text-xs">{diff.commit.author} · {diff.commit.date} · {diff.commit.message}</DialogDescription>
        {diff.loading ? <p role="status" className="p-6 text-xs text-stone-400">正在加载差异…</p> : diff.error ? <p role="alert" className="p-6 text-xs text-red-600">{diff.error}</p> : <DiffViewer diffText={diff.text} filePath={diff.commit.path} />}
      </GitPageDialogContent>
    </GitPageDialog>}
  </>
}
