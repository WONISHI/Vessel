import { Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { originalGraphDocument } from "./original-document"
import { OriginalGraphTerminal } from "./original-terminal"
import { OriginalGraphSettings } from "./original-settings"
import { useDarkAppearance } from "@/hooks/use-dark-appearance"
import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import { GitPageDialog as Dialog, GitPageDialogContent as DialogContent } from "@/pages/git/components/git-page-dialog"
import { DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DiffViewer } from "@/pages/git/components/diff-viewer"
import { toast } from "@/components/ui/sonner"
import { lazyWithRetry } from "@/lib/lazy-retry"
import type { FilePickerRequest, FilePickerWorkspace } from "@/components/workspace-file-picker/types"
import type { OriginalGraphAction, OriginalGraphBootstrap, OriginalGraphRequest } from "../../../../shared/original-git-graph"
import type { ResponseMessage } from "../../../../../packages/@vessel/git-graph/upstream/src/types"

const savedViews = new Map<string, unknown>()
// 与 iframe 通信保存的只是数据，不保留旧 iframe；最近八个仓库之外的状态可在重开时重新加载。
const focusRequests = new Map<string, number>()
const OriginalGraphFile = lazyWithRetry(() => import("./original-file"))
interface Props { root: string; focusCommit?: { hash?: string; nonce: number }; onViewScm?: () => void }

/** Entire upstream Webview, rather than a recreated table wrapped around its graph. */
export function OriginalGitGraphView({ root, focusCommit, onViewScm }: Props) {
  const dark = useDarkAppearance(), visible = useContext(WorkspaceVisible)
  const frame = useRef<HTMLIFrameElement>(null), host = useRef<HTMLDivElement>(null)
  const [revision, setRevision] = useState(0)
  const token = useMemo(() => crypto.randomUUID(), [root, revision])
  const [loaded, setLoaded] = useState<{ token: string; bootstrap: OriginalGraphBootstrap }>()
  const [failure, setFailure] = useState<{ token: string; message: string }>()
  const [action, setAction] = useState<OriginalGraphAction>()
  const ready = useRef(false), focusNonce = useRef(focusRequests.get(root) ?? 0)
  const pendingMessages = useRef<ResponseMessage[]>([])
  const bootstrap = loaded?.token === token ? loaded.bootstrap : undefined
  const document = useMemo(() => bootstrap ? originalGraphDocument(bootstrap, token, savedViews.get(root), dark) : undefined, [bootstrap, token, root])
  const post = useCallback((type: string, payload: Record<string, unknown> = {}) => frame.current?.contentWindow?.postMessage({ type, token, ...payload }, "*"), [token])
  useEffect(() => {
    let active = true
    ready.current = false
    const timeout = setTimeout(() => {
      if (active && !ready.current) setFailure({ token, message: "Git Graph 初始化超时，请重新加载。" })
    }, 15000)
    void window.electronAPI.git.originalGraphBootstrap(root).then(value => { if (active) setLoaded({ token, bootstrap: value }) }).catch(error => { if (active) setFailure({ token, message: String(error) }) })
    return () => { active = false; clearTimeout(timeout) }
  }, [root, token])
  const handleAction = useCallback((value: OriginalGraphAction) => {
    if (value.kind === "reload") { setRevision(previous => previous + 1); return }
    if (value.kind === "error") { toast.error(value.message); return }
    if (value.kind === "scm") { if (onViewScm) onViewScm(); else window.dispatchEvent(new CustomEvent("vessel:open-git-scm", { detail: { root } })); return }
    if (value.kind === "openFile") {
      let opened = false
      const provide: FilePickerRequest = (workspace: FilePickerWorkspace) => {
        if (workspace.root !== root) return
        workspace.openFile({ path: value.path, name: value.path.split(/[\\/]/).pop(), type: "file" }); opened = true
      }
      window.dispatchEvent(new CustomEvent("vessel:request-workspace-files", { detail: provide }))
      if (!opened) window.dispatchEvent(new CustomEvent("vessel:open-git-file", { detail: { root, path: value.path } }))
      return
    }
    setAction(value)
  }, [root, onViewScm])
  const latest = useRef({ dark, handleAction })
  useLayoutEffect(() => { latest.current = { dark, handleAction } })
  useLayoutEffect(() => {
    let active = true
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.token !== token) return
      const data = event.data
      if (data.type === "vessel-git-graph-error") {
        setFailure({ token, message: `Git Graph 加载失败：${String(data.message)}` })
        return
      }
      if (data.type === "vessel-git-graph-state") {
        savedViews.delete(root); savedViews.set(root, data.state)
        while (savedViews.size > 8) { const oldest = savedViews.keys().next().value!; savedViews.delete(oldest); focusRequests.delete(oldest) }
        return
      }
      if (data.type === "vessel-git-graph-state-patch") {
        // 小补丁不能替代完整初始状态，也不能更新另一个 currentRepo 的状态；重开仍依赖完整快照。
        const state = savedViews.get(root)
        if (state && typeof state === "object" && "currentRepo" in state && state.currentRepo === data.patch?.currentRepo && Number.isFinite(data.patch.scrollTop)) Object.assign(state, { scrollTop: data.patch.scrollTop })
        return
      }
      if (data.type === "vessel-git-graph-ready") {
        ready.current = true; post("vessel-git-graph-theme", { dark: latest.current.dark })
        post("vessel-git-graph-layout")
        if (pendingMessages.current.length) { post("vessel-git-graph-response", { messages: pendingMessages.current }); pendingMessages.current = [] }
        return
      }
      if (data.type !== "vessel-git-graph-request") return
      const message = data.message as OriginalGraphRequest
      void window.electronAPI.git.originalGraphRequest(root, message).then(result => {
        if (!active) return
        post("vessel-git-graph-response", { messages: result.messages })
        result.actions.forEach(latest.current.handleAction)
        if (message.command !== "fetchAvatar" && /^(add|apply|branchFrom|checkout|cherrypick|clean|createBranch|delete|drop|edit|fetch|merge|pop|prune|pull|push|rebase|rename|reset|revert)/.test(message.command)) {
          window.dispatchEvent(new CustomEvent("vessel:git-repository-updated", { detail: root }))
        }
      }).catch(error => {
        if (!active) return
        const reason = String(error)
        post("vessel-git-graph-response", { messages: [{ ...message, error: reason, errors: [reason], commitDetails: null, fileChanges: [] }] })
      })
    }
    window.addEventListener("message", receive)
    return () => { active = false; window.removeEventListener("message", receive) }
  }, [root, token, post])
  useEffect(() => { post("vessel-git-graph-theme", { dark }) }, [dark, post])
  useEffect(() => {
    const element = host.current
    if (!element || !visible || !bootstrap) return
    const layout = () => {
      if (ready.current && element.clientWidth > 0 && element.clientHeight > 0) post("vessel-git-graph-layout")
    }
    const observer = new ResizeObserver(layout)
    observer.observe(element)
    layout()
    return () => observer.disconnect()
  }, [visible, bootstrap, post])
  useEffect(() => {
    const element = host.current!
    const find = () => post("vessel-git-graph-find")
    element.addEventListener("vessel:find-in-git-graph", find)
    return () => element.removeEventListener("vessel:find-in-git-graph", find)
  }, [post])
  useEffect(() => {
    if (!focusCommit?.nonce) { focusNonce.current = 0; focusRequests.set(root, 0); return }
    if (!bootstrap || focusCommit.nonce === focusNonce.current || !focusCommit.hash) return
    focusNonce.current = focusCommit.nonce
    focusRequests.set(root, focusCommit.nonce)
    const message = { command: "loadRepos", repos: bootstrap.initialState.repos, lastActiveRepo: root, loadViewTo: { repo: root, commitDetails: { commitHash: focusCommit.hash, compareWithHash: null } } } as ResponseMessage
    if (ready.current) post("vessel-git-graph-response", { messages: [message] })
    else pendingMessages.current = [message]
  }, [focusCommit?.hash, focusCommit?.nonce, bootstrap, root, post])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => { if (visible && ready.current) post("vessel-git-graph-response", { messages: [{ command: "refresh" }] satisfies ResponseMessage[] }) }
    const off = window.electronAPI.onFilesChanged?.(directory => { if (directory === root || directory.startsWith(`${root}/`)) { clearTimeout(timer); timer = setTimeout(refresh, 300) } })
    const unwatch = window.electronAPI.git.onOriginalGraphChanged?.(root, refresh)
    window.addEventListener("focus", refresh)
    return () => { off?.(); unwatch?.(); clearTimeout(timer); window.removeEventListener("focus", refresh) }
  }, [root, visible, post])
  return <div ref={host} className="vessel-original-git-graph flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden" aria-label="Git Graph">
    {failure?.token === token ? <div className="p-5 text-sm"><p role="alert">{failure.message}</p><button type="button" className="mt-3 rounded border px-3 py-1" onClick={() => setRevision(value => value + 1)}>重新加载 Git Graph</button></div>
      : document ? <iframe ref={frame} title="Git Graph" className="h-full min-h-0 w-full min-w-0 flex-1 border-0" sandbox="allow-scripts" srcDoc={document} />
        : <p role="status" className="p-5 text-sm text-muted-foreground">正在加载原版 Git Graph…</p>}
    <Dialog open={!!action && visible} onOpenChange={open => { if (!open) setAction(undefined) }}>
      <DialogContent onCloseAutoFocus={event => { event.preventDefault(); if (visible) frame.current?.focus() }} className="flex h-[80vh] max-h-[90vh] w-[90vw] max-w-[1400px] min-w-0 flex-col overflow-hidden">
        <DialogHeader><DialogTitle>{action?.kind === "settings" ? "Git Graph 设置" : action?.kind === "terminal" ? action.name ?? "Git Graph 终端" : `${action?.path ?? "文件"}${action?.hash ? ` · ${action.hash.slice(0, 8)}` : ""}`}</DialogTitle></DialogHeader>
        <div className="min-h-0 min-w-0 flex-1">
          {action?.kind === "diff" && <DiffViewer diffText={action.diff} filePath={action.path} />}
          {action?.kind === "file" && <Suspense fallback={<p className="p-3 text-xs">正在打开历史文件…</p>}><OriginalGraphFile root={root} hash={action.hash} path={action.path} content={action.content} /></Suspense>}
          {action?.kind === "terminal" && <OriginalGraphTerminal root={root} command={action.command} />}
          {action?.kind === "settings" && <OriginalGraphSettings initial={action.settings} onSave={async settings => { const result = await window.electronAPI.git.originalGraphRequest(root, { command: "saveExtensionSettings", settings }); setAction(undefined); result.actions.forEach(handleAction) }} />}
        </div>
      </DialogContent>
    </Dialog>
  </div>
}
