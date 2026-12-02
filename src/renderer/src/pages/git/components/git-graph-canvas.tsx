import { useEffect, useMemo, useRef, useState } from "react"
import { GitBranch, RefreshCcw, Copy } from "lucide-react"
import type { GitCommitDetail, GitCommitItem } from "@vessel/type"
import { computeGitTopology, getGraphWidth, GitGraphSvg } from "./git-graph"
import { DiffViewer } from "./diff-viewer"
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu"
import { toast } from "@/components/ui/sonner"
import "@/pages/git/dark.css"

/** A project-bound history tab, independent of the repository selected on the Git page. */
export default function GitGraphCanvas({ root }: { root: string }) {
  const [commits, setCommits] = useState<GitCommitItem[]>([])
  const [total, setTotal] = useState(0)
  const [branch, setBranch] = useState("")
  const [all, setAll] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [isRepo, setIsRepo] = useState(true)
  const [selected, setSelected] = useState("")
  const [detail, setDetail] = useState<GitCommitDetail>()
  const [file, setFile] = useState("")
  const [diff, setDiff] = useState("")
  const [detailError, setDetailError] = useState("")
  const revision = useRef(0)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; revision.current++ } }, [])
  useEffect(() => {
    const request = ++revision.current
    void (async () => {
      const repo = await window.electronAPI.git.isRepo(root)
      if (!mounted.current || request !== revision.current) return
      setIsRepo(repo)
      if (!repo) { setTotal(0); return }
      const [history, count, branches] = await Promise.all([
        window.electronAPI.git.getLog(root, 200, 0, all), window.electronAPI.git.getLogCount(root, all), window.electronAPI.git.getBranches(root)
      ])
      if (!mounted.current || request !== revision.current) return
      setCommits(history); setTotal(count); setBranch(branches.current)
    })().catch(reason => { if (mounted.current && request === revision.current) setError(String(reason)) })
      .finally(() => { if (mounted.current && request === revision.current) setLoading(false) })
  }, [root, all, refresh])
  const loadMore = async () => {
    if (loading) return
    const request = revision.current
    setLoading(true); setError("")
    try {
      const more = await window.electronAPI.git.getLog(root, 200, commits.length, all)
      if (!mounted.current || request !== revision.current) return
      setCommits(previous => [...new Map([...previous, ...more].map(commit => [commit.hash, commit])).values()])
      if (!more.length) setTotal(commits.length)
    } catch (reason) { if (mounted.current && request === revision.current) setError(String(reason)) }
    finally { if (mounted.current && request === revision.current) setLoading(false) }
  }
  useEffect(() => {
    let active = true
    if (selected) void window.electronAPI.git.getCommitDetail(root, selected).then(value => {
      if (active) setDetail(value)
    }).catch(reason => { if (active) setDetailError(String(reason)) })
    return () => { active = false }
  }, [root, selected])
  useEffect(() => {
    let active = true
    if (file && selected) void window.electronAPI.git.getDiff(root, file, false, selected).then(value => {
      if (active) setDiff(value.diff)
    }).catch(reason => { if (active) setDetailError(String(reason)) })
    return () => { active = false }
  }, [root, selected, file])
  const selectCommit = (hash: string) => { setSelected(hash); setDetail(undefined); setDetailError(""); setFile(""); setDiff("") }
  const resetView = () => { setLoading(true); setError(""); setCommits([]); setTotal(0); setIsRepo(true); selectCommit("") }
  const topology = useMemo(() => computeGitTopology(commits), [commits])
  const graphWidth = getGraphWidth(topology.maxColumns)
  const copy = (text: string) => { void navigator.clipboard.writeText(text).catch(reason => toast.error(String(reason))) }
  return <section aria-label="Git Graph" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-white text-stone-700 dark:bg-[#22272e] dark:text-[#cdd9e5]">
    <header className="flex shrink-0 flex-wrap items-center gap-4 border-b px-4 py-3 text-xs dark:border-[#444c56]">
      <strong className="inline-flex items-center gap-2"><GitBranch className="size-4 text-green-600" />Git Graph</strong>
      <span className="min-w-0 max-w-64 truncate" data-title={root}>{root.split(/[\\/]/).filter(Boolean).pop()} · {branch || "无分支"}</span>
      <label className="inline-flex items-center gap-2"><input type="checkbox" checked={all} onChange={event => { resetView(); setAll(event.target.checked) }} />全部分支（含远程）</label>
      <span>{commits.length} / {total} 条提交</span>
      <button type="button" aria-label="刷新 Git Graph" className="ml-auto rounded p-1 hover:bg-stone-100 dark:hover:bg-white/10" onClick={() => { resetView(); setRefresh(value => value + 1) }}><RefreshCcw className={`size-4 ${loading ? "animate-spin" : ""}`} /></button>
    </header>
    {error && <p role="alert" className="p-3 text-sm text-red-500">{error}</p>}
    {!isRepo ? <p className="p-8 text-center text-sm">当前项目不是 Git 仓库</p> : <>
      <ScrollArea className="min-h-0 flex-1" horizontal>
        <div style={{ minWidth: 850 }}>
          <div className="flex h-8 items-center border-b bg-stone-50 text-xs dark:border-[#444c56] dark:bg-[#2d333b]"><span className="shrink-0 px-3" style={{ width: graphWidth }}>提交图</span><span className="min-w-0 flex-1 px-2">提交信息 / 分支 / 标签</span><span className="w-28 shrink-0">作者</span><span className="w-40 shrink-0">提交时间</span><span className="w-24 shrink-0">提交</span></div>
          <div className="relative">
            <div className="absolute left-0 top-0"><GitGraphSvg {...topology} selectedIndex={commits.findIndex(commit => commit.hash === selected)} onSelectIndex={index => selectCommit(commits[index].hash)} currentBranch={branch} /></div>
            {commits.map(commit => <ContextMenu key={commit.hash}><ContextMenuTrigger asChild><button type="button" aria-pressed={selected === commit.hash} className={`flex h-8 w-full items-center text-left text-xs hover:bg-green-50 dark:hover:bg-white/5 ${selected === commit.hash ? "bg-green-100 dark:bg-green-900/30" : ""}`} onClick={() => selectCommit(commit.hash)}>
              <span className="shrink-0" style={{ width: graphWidth }} />
              <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden px-2">{commit.refs.map(ref => <span className="max-w-36 shrink-0 truncate rounded bg-green-100 px-1 text-[10px] text-green-700 dark:bg-green-900/40 dark:text-green-300" key={ref} data-title={ref}>{ref}</span>)}<span className="min-w-0 truncate" data-title={commit.message}>{commit.message.split("\n")[0]}</span></span>
              <span className="w-28 shrink-0 truncate" data-title={commit.email}>{commit.author}</span><span className="w-40 shrink-0 truncate">{new Date(commit.date).toLocaleString("zh-CN")}</span><span className="w-24 shrink-0 font-mono">{commit.hash.slice(0, 8)}</span>
            </button></ContextMenuTrigger><ContextMenuContent><ContextMenuItem onSelect={() => copy(commit.hash)}><Copy />复制提交哈希</ContextMenuItem><ContextMenuItem onSelect={() => copy(commit.message)}><Copy />复制提交信息</ContextMenuItem></ContextMenuContent></ContextMenu>)}
          </div>
          {!commits.length && <p role="status" className="p-8 text-center text-sm">{loading ? "正在加载提交历史…" : error ? "提交历史加载失败" : "暂无提交记录"}</p>}
          {commits.length < total && <button className="h-10 w-full text-xs hover:bg-stone-100 disabled:opacity-50 dark:hover:bg-white/5" disabled={loading} onClick={() => void loadMore()}>{loading ? "正在加载…" : "加载更多提交"}</button>}
        </div><ScrollBar orientation="horizontal" />
      </ScrollArea>
      {selected && <div className="flex h-[38%] min-h-40 shrink-0 border-t dark:border-[#444c56]">
        <ScrollArea className="w-[40%] min-w-64 shrink-0 border-r dark:border-[#444c56]"><div className="space-y-2 p-3 text-xs">
          <div className="flex items-center justify-between"><strong>提交详情</strong><button type="button" aria-label="关闭提交详情" onClick={() => selectCommit("")}>关闭</button></div>
          {detailError && <p role="alert" className="text-red-500">{detailError}</p>}
          {!detail ? <p>正在加载…</p> : <><p className="break-all font-mono">{detail.hash}</p><p>{detail.author} &lt;{detail.email}&gt;</p><p>{new Date(detail.date).toLocaleString("zh-CN")}</p><pre className="whitespace-pre-wrap break-words font-sans">{detail.message}</pre>
            {detail.files.map(entry => <button type="button" className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-stone-100 dark:hover:bg-white/5 ${file === entry.path ? "bg-green-50 dark:bg-green-900/30" : ""}`} key={entry.path} onClick={() => { setFile(entry.path); setDiff(""); setDetailError("") }}><span className="min-w-0 flex-1 truncate" data-title={entry.path}>{entry.path}</span><span className="text-green-600">+{entry.additions}</span><span className="text-red-500">−{entry.deletions}</span></button>)}</>}
        </div></ScrollArea>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{file ? <DiffViewer diffText={diff} filePath={file} /> : <p className="p-6 text-xs text-stone-400">选择提交中的文件查看差异</p>}</div>
      </div>}
    </>}
  </section>
}
