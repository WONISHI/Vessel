import { useState } from "react"
import { Download, FolderOpen, LoaderCircle } from "lucide-react"
import { GitPageDialog, GitPageDialogContent } from "./git-page-dialog"
import { RemoteDialogFooter, RemoteDialogHeader } from "./remote-dialog-layout"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/sonner"
import { cleanGitErrorMessage } from "@/pages/git/utils"

/** Two steps: enter an http(s)/ssh address and connect, then pick a branch (skipped when there is only one) and clone. */
export function GitCloneDialog({ parent, onClose, onCloned }: { parent: string; onClose: () => void; onCloned: (path: string) => void }) {
  const [url, setUrl] = useState("")
  const [remote, setRemote] = useState<{ branches: string[]; head?: string } | null>(null)
  const [branch, setBranch] = useState("")
  const [busy, setBusy] = useState<"" | "connect" | "clone">("")
  const git = window.electronAPI.git

  const connect = async () => {
    if (busy || !url.trim()) return
    setBusy("connect")
    try {
      const result = await git.lsRemote(url.trim())
      setRemote(result)
      setBranch(result.head ?? result.branches[0] ?? "")
    } catch (error) {
      toast.error("连接仓库失败", { description: cleanGitErrorMessage(error) })
    } finally { setBusy("") }
  }

  const clone = async () => {
    if (busy || !remote) return
    setBusy("clone")
    try {
      const path = await git.cloneRepository(url.trim(), parent, branch || undefined)
      onCloned(path)
      onClose()
    } catch (error) {
      toast.error("克隆失败", { description: cleanGitErrorMessage(error) })
      setBusy("")
    }
  }

  const single = remote && remote.branches.length <= 1
  return (
    <GitPageDialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <GitPageDialogContent showCloseButton={false} className="flex max-w-[460px] flex-col gap-0 overflow-hidden p-0">
        <RemoteDialogHeader icon={<Download className="size-4" />} title={remote ? "选择分支" : "克隆仓库"} description={remote ? "选择要克隆的分支，克隆完成后可直接打开仓库" : "输入仓库的 http(s) 或 ssh 地址"} />
        <div className="space-y-3 px-5 py-4 text-xs">
          <p className="flex items-center gap-1.5 text-stone-500"><FolderOpen className="size-3.5 shrink-0" /><span className="min-w-0 truncate" title={parent}>存放到：{parent}</span></p>
          {!remote ? (
            <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void connect() }}>
              <Input autoFocus aria-label="仓库地址" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://github.com/user/repo.git 或 git@github.com:user/repo.git" className="h-9 text-xs" disabled={!!busy} spellCheck={false} />
              <button type="submit" hidden />
            </form>
          ) : (
            <>
              <p className="truncate font-mono text-[11px] text-stone-500" title={url}>{url.trim()}</p>
              {remote.branches.length === 0 ? <p className="text-amber-600">远程仓库还没有任何分支，将克隆为空仓库。</p>
                : single ? <p>仅有一个分支：<span className="font-mono font-medium">{remote.branches[0]}</span>，将直接克隆。</p>
                  : (
                    <Select value={branch} onValueChange={(value) => { if (value) setBranch(value) }} disabled={!!busy}>
                      <SelectTrigger aria-label="分支" className="h-9 text-xs"><SelectValue placeholder="选择分支" /></SelectTrigger>
                      <SelectContent>{remote.branches.map((name) => <SelectItem key={name} value={name}>{name}{name === remote.head ? "（默认）" : ""}</SelectItem>)}</SelectContent>
                    </Select>
                  )}
            </>
          )}
        </div>
        <RemoteDialogFooter>
          {remote && <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => setRemote(null)}>上一步</Button>}
          <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={onClose}>取消</Button>
          {!remote
            ? <Button type="button" size="sm" disabled={!!busy || !url.trim()} className="bg-green-600 text-white hover:bg-green-700" onClick={() => void connect()}>{busy === "connect" && <LoaderCircle className="size-3.5 animate-spin" />}{busy === "connect" ? "连接中…" : "连接"}</Button>
            : <Button type="button" size="sm" disabled={!!busy} className="bg-green-600 text-white hover:bg-green-700" onClick={() => void clone()}>{busy === "clone" && <LoaderCircle className="size-3.5 animate-spin" />}{busy === "clone" ? "正在克隆…" : "克隆"}</Button>}
        </RemoteDialogFooter>
      </GitPageDialogContent>
    </GitPageDialog>
  )
}
