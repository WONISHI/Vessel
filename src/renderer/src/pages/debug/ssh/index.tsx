import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { toast } from "@/components/ui/sonner"
import "@/components/styles/tool-page-header.css"
import "@/pages/debug/workbench.css"
import type { SshConnectionRecord } from "@vessel/type"
import { KeyRound, Lock, Pencil, Play, Plus, RotateCw, ShieldAlert, ShieldCheck, Terminal, Trash2, X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { connectionError } from "../connections/error-text"
import { EmptyState } from "../connections/empty-state"
import { SecretDialog } from "../connections/secret-dialog"
import { SshFormDialog } from "../connections/ssh-form-dialog"
import { useSecretPrompt } from "../connections/use-secret-prompt"
import { SshTerminal, type SshTabStatus } from "./ssh-terminal"

interface SshTab {
  id: string
  record: SshConnectionRecord
  secret?: string
  status: SshTabStatus
}

const newTabId = () => `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
const statusLabel: Record<SshTabStatus, string> = { connecting: "连接中…", connected: "已连接", closed: "已断开", failed: "连接失败" }
const statusColor: Record<SshTabStatus, string> = { connecting: "bg-amber-400", connected: "bg-green-500", closed: "bg-stone-400", failed: "bg-red-500" }

/** SSH connection manager with persistent interactive terminals. */
export default function SshTool() {
  const [connections, setConnections] = useState<SshConnectionRecord[]>([])
  const [tabs, setTabs] = useState<SshTab[]>([])
  const [activeId, setActiveId] = useState("")
  const [editor, setEditor] = useState<SshConnectionRecord | null | undefined>(undefined)
  const [removing, setRemoving] = useState<SshConnectionRecord | null>(null)
  const prompt = useSecretPrompt()
  const activeTab = tabs.find((tab) => tab.id === activeId)

  useEffect(() => {
    let alive = true
    void window.electronAPI.connections.listSsh().then((list) => { if (alive) setConnections(list) }).catch((error) => toast.error(connectionError(error)))
    return () => { alive = false }
  }, [])

  const open = useCallback(async (record: SshConnectionRecord) => {
    let secret: string | undefined
    if (record.authType === "password" && !record.secretSaved) {
      const answer = await prompt.ask(`连接 ${record.name}`, `请输入 ${record.username}@${record.host} 的 SSH 密码。`)
      if (answer === null) return
      secret = answer
    }
    const tab: SshTab = { id: newTabId(), record, secret, status: "connecting" }
    setTabs((current) => [...current, tab])
    setActiveId(tab.id)
  }, [prompt])

  const closeTab = (id: string) => {
    setTabs((current) => {
      const index = current.findIndex((tab) => tab.id === id)
      const next = current.filter((tab) => tab.id !== id)
      if (id === activeId) setActiveId(next[Math.min(index, next.length - 1)]?.id ?? "")
      return next
    })
  }

  const reconnect = async (tab: SshTab) => {
    let secret = tab.secret
    if (tab.record.authType === "password" && !tab.record.secretSaved && secret === undefined) {
      const answer = await prompt.ask(`重新连接 ${tab.record.name}`, "请输入 SSH 密码。")
      if (answer === null) return
      secret = answer
    }
    const fresh: SshTab = { ...tab, id: newTabId(), secret, status: "connecting" }
    setTabs((current) => current.map((item) => (item.id === tab.id ? fresh : item)))
    setActiveId(fresh.id)
  }

  const setStatus = useCallback((id: string, status: SshTabStatus) => setTabs((current) => current.map((tab) => (tab.id === id && tab.status !== status ? { ...tab, status } : tab))), [])

  const remove = async (record: SshConnectionRecord) => {
    try {
      setConnections(await window.electronAPI.connections.deleteSsh(record.id))
      setRemoving(null)
    } catch (error) {
      toast.error(connectionError(error))
    }
  }

  const menu = (item: SshConnectionRecord) => (
    <ContextMenuContent className="w-44">
      <ContextMenuItem onSelect={() => void open(item)}><Play />连接</ContextMenuItem>
      <ContextMenuItem onSelect={() => setEditor(item)}><Pencil />编辑</ContextMenuItem>
      <ContextMenuItem onSelect={() => void window.electronAPI.connections.forgetSshHost(item.id).then(() => toast.success("已重置主机密钥，下次连接将重新信任")).catch((error) => toast.error(connectionError(error)))}><ShieldAlert />重置主机密钥</ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => setRemoving(item)}><Trash2 />删除</ContextMenuItem>
    </ContextMenuContent>
  )

  return (
    <div className="dev-tool-page flex h-full min-h-0 min-w-0 flex-col">
      <SecretDialog request={prompt.request} onResolve={prompt.settle} />
      {editor !== undefined && <SshFormDialog record={editor} onClose={() => setEditor(undefined)} onSaved={(list) => setConnections(list)} />}
      <ConfirmDialog open={!!removing} onOpenChange={(value) => { if (!value) setRemoving(null) }} title="删除 SSH 连接" description={`确定删除“${removing?.name ?? ""}”吗？已保存的密码也会一并删除。`} confirmText="删除" onConfirm={() => removing && void remove(removing)} />
      <header className="tool-page-header">
        <span className="tool-page-brand"><Terminal size={16} /></span>
        <div className="tool-page-heading">
          <h2>SSH 连接</h2>
          <p>管理远程服务器连接 · 密码由系统钥匙串加密保存</p>
        </div>
        <div className="tool-page-actions">
          <Button size="sm" variant="outline" onClick={() => setEditor(null)}><Plus size={14} />新建连接</Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        {tabs.length > 0 && (
          <aside className="flex w-56 shrink-0 flex-col border-r bg-stone-50/70 dark:bg-white/[0.02]">
            <div className="flex items-center justify-between px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
              <span>连接 · {connections.length}</span>
              <button type="button" aria-label="新建连接" data-title="新建连接" className="rounded p-1 hover:bg-stone-200/70 hover:text-stone-700 dark:hover:bg-white/10" onClick={() => setEditor(null)}><Plus className="size-3.5" /></button>
            </div>
            <ScrollArea className="min-h-0 flex-1 px-2 pb-2">
              <div className="flex flex-col gap-2 py-1">
              {connections.map((item) => (
                <ContextMenu key={item.id}>
                  <ContextMenuTrigger asChild>
                    <div className={`group relative flex cursor-pointer items-center gap-2.5 overflow-hidden rounded-lg px-2.5 py-2 text-xs transition-colors ${activeTab?.record.id === item.id ? "bg-green-50 before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r before:bg-green-500 dark:bg-green-500/10" : "hover:bg-stone-100 dark:hover:bg-white/10"}`} onDoubleClick={() => void open(item)}>
                      <span className="relative grid size-7 shrink-0 place-items-center rounded-md bg-green-50 text-green-600 dark:bg-green-500/15">
                        <Terminal className="size-3.5" />
                        {tabs.some((tab) => tab.record.id === item.id && tab.status === "connected") && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-green-500 ring-2 ring-white dark:ring-stone-900" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{item.name}</div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">{item.username}@{item.host}</div>
                      </div>
                      <button type="button" aria-label="连接" data-title="新开会话" className="rounded p-1 text-green-600 opacity-0 hover:bg-green-50 group-hover:opacity-100 dark:hover:bg-green-500/15" onClick={() => void open(item)}><Play className="size-3" /></button>
                    </div>
                  </ContextMenuTrigger>
                  {menu(item)}
                </ContextMenu>
              ))}
              </div>
            </ScrollArea>
          </aside>
        )}
        <section className="flex min-w-0 flex-1 flex-col">
          {tabs.length > 0 ? (
            <>
              <div role="tablist" aria-label="SSH 会话" className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-white px-3 py-2 dark:bg-transparent">
                {tabs.map((tab) => (
                  <div key={tab.id} role="tab" aria-selected={tab.id === activeId} tabIndex={0} onClick={() => setActiveId(tab.id)} onKeyDown={(event) => { if (event.key === "Enter") setActiveId(tab.id) }}
                    className={`flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors ${tab.id === activeId ? "border-green-200 bg-white text-green-700 shadow-sm dark:border-green-500/30 dark:bg-green-500/15 dark:text-green-400" : "border-transparent text-stone-500 hover:bg-stone-100 dark:hover:bg-white/10"}`}>
                    <span className={`size-1.5 rounded-full ${statusColor[tab.status]}`} />
                    <span className="max-w-32 truncate">{tab.record.name}</span>
                    {(tab.status === "closed" || tab.status === "failed") && <button type="button" aria-label="重新连接" data-title="重新连接" className="rounded p-0.5 hover:bg-stone-200 dark:hover:bg-white/10" onClick={(event) => { event.stopPropagation(); void reconnect(tab) }}><RotateCw className="size-3" /></button>}
                    <button type="button" aria-label="关闭会话" data-title="关闭会话" className="rounded p-0.5 hover:bg-stone-200 dark:hover:bg-white/10" onClick={(event) => { event.stopPropagation(); closeTab(tab.id) }}><X className="size-3" /></button>
                  </div>
                ))}
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {activeTab && (
                    <div className="flex h-9 shrink-0 items-center gap-2.5 border-b bg-stone-50 px-3 text-[11px] dark:bg-white/5">
                      <span className={`size-2 rounded-full ${statusColor[activeTab.status]} ${activeTab.status === "connecting" ? "animate-pulse" : ""}`} />
                      <span className="font-mono text-foreground">{activeTab.record.username}@{activeTab.record.host}<span className="text-muted-foreground">:{activeTab.record.port}</span></span>
                      <span className="text-muted-foreground">{statusLabel[activeTab.status]}</span>
                      <span className="ml-auto flex items-center gap-1">
                        {(activeTab.status === "closed" || activeTab.status === "failed") && <button type="button" className="flex items-center gap-1 rounded-md bg-green-600 px-2 py-1 text-white hover:bg-green-500" onClick={() => void reconnect(activeTab)}><RotateCw className="size-3" />重新连接</button>}
                        <button type="button" className="flex items-center gap-1 rounded-md px-2 py-1 text-muted-foreground hover:bg-stone-200/70 hover:text-foreground dark:hover:bg-white/10" onClick={() => closeTab(activeTab.id)}><X className="size-3" />关闭会话</button>
                      </span>
                    </div>
                  )}
                  <div className="relative min-h-0 flex-1">
                    {tabs.map((tab) => (
                      <div key={tab.id} className="absolute inset-0" hidden={tab.id !== activeId}>
                        <SshTerminal record={tab.record} secret={tab.secret} active={tab.id === activeId} onStatus={(status) => setStatus(tab.id, status)} askPassphrase={() => prompt.ask("私钥口令", `请输入 ${tab.record.name} 私钥的口令。`)} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : connections.length === 0 ? (
            <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-gradient-to-b from-stone-50/80 to-transparent dark:from-white/[0.02]">
              <div>
                <EmptyState icon={Terminal} title="连接你的第一台服务器" description="保存连接后双击即可打开终端；密码由系统钥匙串加密保存，数据库也能通过它建立 SSH 隧道。" action={<Button className="bg-green-600 text-white hover:bg-green-700" onClick={() => setEditor(null)}><Plus size={14} />新建 SSH 连接</Button>} />
                <div className="mx-auto mt-2 grid max-w-xl grid-cols-3 gap-3 px-6">
                  {[[ShieldCheck, "安全存储", "钥匙串加密保存凭据"], [Terminal, "多会话", "同时打开多个终端"], [KeyRound, "密钥登录", "支持私钥与口令"]].map(([Icon, title, text]) => {
                    const Glyph = Icon as typeof Terminal
                    return <div key={title as string} className="rounded-xl border bg-card p-3 text-center"><Glyph className="mx-auto mb-1.5 size-4 text-green-600" /><p className="text-xs font-medium">{title as string}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{text as string}</p></div>
                  })}
                </div>
              </div>
            </div>
          ) : (
            <ScrollArea className="min-h-0 flex-1 bg-gradient-to-b from-stone-50/80 to-transparent dark:from-white/[0.02]">
              <div className="mx-auto max-w-3xl px-8 py-8">
                <h3 className="text-base font-semibold">开始一个会话</h3>
                <p className="mb-5 mt-1 text-xs text-muted-foreground">点击卡片打开终端，也可以右键查看更多操作</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {connections.map((item) => (
                    <ContextMenu key={item.id}>
                      <ContextMenuTrigger asChild>
                        <div role="button" tabIndex={0} onClick={() => void open(item)} onKeyDown={(event) => { if (event.key === "Enter") void open(item) }}
                          className="group relative cursor-pointer rounded-xl border bg-card p-4 transition hover:-translate-y-0.5 hover:border-green-400/60 hover:shadow-md">
                          <div className="flex items-start gap-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-green-500 to-emerald-600 text-white shadow-sm"><Terminal className="size-5" /></span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-semibold">{item.name}</div>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{item.username}@{item.host}:{item.port}</div>
                            </div>
                          </div>
                          <div className="mt-3 flex items-center gap-1.5 text-[11px]">
                            <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-stone-600 dark:bg-white/10 dark:text-stone-300">{item.authType === "privateKey" ? <KeyRound className="size-3" /> : <Lock className="size-3" />}{item.authType === "privateKey" ? "私钥" : "密码"}</span>
                            {item.secretSaved && <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-green-700 dark:bg-green-500/15 dark:text-green-400"><ShieldCheck className="size-3" />已加密保存</span>}
                            <span className="ml-auto flex opacity-0 transition group-hover:opacity-100">
                              <button type="button" aria-label="编辑" data-title="编辑" className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-white/10" onClick={(event) => { event.stopPropagation(); setEditor(item) }}><Pencil className="size-3.5" /></button>
                              <button type="button" aria-label="删除" data-title="删除" className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-500/10" onClick={(event) => { event.stopPropagation(); setRemoving(item) }}><Trash2 className="size-3.5" /></button>
                            </span>
                          </div>
                        </div>
                      </ContextMenuTrigger>
                      {menu(item)}
                    </ContextMenu>
                  ))}
                  <button type="button" onClick={() => setEditor(null)} className="grid min-h-[104px] place-items-center rounded-xl border-2 border-dashed text-xs text-muted-foreground transition hover:border-green-400 hover:bg-green-50/50 hover:text-green-700 dark:hover:bg-green-500/10">
                    <span className="flex flex-col items-center gap-1.5"><Plus className="size-5" />新建连接</span>
                  </button>
                </div>
              </div>
            </ScrollArea>
          )}
        </section>
      </div>
    </div>
  )
}
