import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable-panels"
import { ScrollArea } from "@/components/ui/scroll-area"
import { toast } from "@/components/ui/sonner"
import "@/components/styles/tool-page-header.css"
import "@/pages/debug/workbench.css"
import type { DbConnectionRecord, DbTableRef, DbType, SshConnectionRecord } from "@vessel/type"
import { Database, FileCode2, Plus, Table2, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { DbFormDialog } from "../connections/db-form-dialog"
import { connectionError } from "../connections/error-text"
import { SecretDialog } from "../connections/secret-dialog"
import { useSecretPrompt } from "../connections/use-secret-prompt"
import { DbHome } from "./db-home"
import { DbTree, type DbSession } from "./db-tree"
import { QueryTab, type QueryTabState } from "./query-tab"
import TableTab from "./table-tab"

type DbTab =
  | { id: string; kind: "query"; title: string; connectionId: string; sessionId: string; query: QueryTabState }
  | { id: string; kind: "table"; title: string; connectionId: string; sessionId: string; tableRef: DbTableRef }

const newId = () => `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

/** `select * from <table>` with the dialect's identifier quoting. */
function selectAll(type: DbType, ref: DbTableRef) {
  const quote = (name: string) => (type === "mysql" ? `\`${name.replaceAll("`", "``")}\`` : `"${name.replaceAll('"', '""')}"`)
  const parts = type === "postgresql" ? [ref.schema || "public", ref.table] : type === "mysql" ? [ref.database, ref.table] : [ref.table]
  return `select * from ${parts.filter((part): part is string => !!part).map(quote).join(".")} limit 100;`
}

/** Database client: saved connections (optionally through SSH), SQL editor, table browser. */
export default function DatabaseTool() {
  const [connections, setConnections] = useState<DbConnectionRecord[]>([])
  const [sshList, setSshList] = useState<SshConnectionRecord[]>([])
  const [sessions, setSessions] = useState<Record<string, DbSession>>({})
  const [databases, setDatabases] = useState<Record<string, string[]>>({})
  const [connectingId, setConnectingId] = useState("")
  const [tabs, setTabs] = useState<DbTab[]>([])
  const [activeId, setActiveId] = useState("")
  const [editor, setEditor] = useState<DbConnectionRecord | null | undefined>(undefined)
  const [removing, setRemoving] = useState<DbConnectionRecord | null>(null)
  const prompt = useSecretPrompt()
  const sessionsRef = useRef(sessions)
  useEffect(() => { sessionsRef.current = sessions }, [sessions])

  useEffect(() => {
    let alive = true
    const api = window.electronAPI.connections
    void Promise.all([api.listDb(), api.listSsh()]).then(([db, ssh]) => { if (alive) { setConnections(db); setSshList(ssh) } }).catch((error) => toast.error(connectionError(error)))
    return () => {
      alive = false
      for (const session of Object.values(sessionsRef.current)) void api.disconnectDb(session.sessionId).catch(() => {})
    }
  }, [])

  const connect = useCallback(async (record: DbConnectionRecord): Promise<DbSession | null> => {
    const existing = sessionsRef.current[record.id]
    if (existing) return existing
    const api = window.electronAPI.connections
    let secret: string | undefined
    let sshSecret: string | undefined
    if (record.type !== "sqlite" && !record.secretSaved) {
      const answer = await prompt.ask(`连接 ${record.name}`, `请输入 ${record.username || "数据库"} 的密码（无密码可直接确认）。`)
      if (answer === null) return null
      secret = answer
    }
    const ssh = sshList.find((item) => item.id === record.sshId)
    if (ssh && ssh.authType === "password" && !ssh.secretSaved) {
      const answer = await prompt.ask(`SSH 隧道 ${ssh.name}`, `请输入 ${ssh.username}@${ssh.host} 的 SSH 密码。`)
      if (answer === null) return null
      sshSecret = answer
    }
    setConnectingId(record.id)
    try {
      let result
      try {
        result = await api.connectDb(record.id, { secret, sshSecret })
      } catch (error) {
        if (!ssh || ssh.authType !== "privateKey" || !/passphrase/i.test(connectionError(error))) throw error
        const answer = await prompt.ask("私钥口令", `请输入 ${ssh.name} 私钥的口令。`)
        if (answer === null) return null
        result = await api.connectDb(record.id, { secret, sshSecret: answer })
      }
      const session = { sessionId: result.sessionId, database: result.database }
      sessionsRef.current = { ...sessionsRef.current, [record.id]: session }
      setSessions(sessionsRef.current)
      return session
    } catch (error) {
      toast.error(connectionError(error))
      return null
    } finally {
      setConnectingId("")
    }
  }, [prompt, sshList])

  const dropTabs = (connectionId: string) => setTabs((current) => {
    const next = current.filter((tab) => tab.connectionId !== connectionId)
    setActiveId((active) => (next.some((tab) => tab.id === active) ? active : next[0]?.id ?? ""))
    return next
  })

  const disconnect = useCallback(async (record: DbConnectionRecord) => {
    const session = sessionsRef.current[record.id]
    if (!session) return
    const { [record.id]: _removed, ...rest } = sessionsRef.current
    sessionsRef.current = rest
    setSessions(rest)
    dropTabs(record.id)
    await window.electronAPI.connections.disconnectDb(session.sessionId).catch(() => {})
  }, [])

  const openTable = (record: DbConnectionRecord, session: DbSession, tableRef: DbTableRef) => {
    const existing = tabs.find((tab) => tab.kind === "table" && tab.sessionId === session.sessionId && JSON.stringify(tab.tableRef) === JSON.stringify(tableRef))
    if (existing) { setActiveId(existing.id); return }
    const tab: DbTab = { id: newId(), kind: "table", title: tableRef.table, connectionId: record.id, sessionId: session.sessionId, tableRef }
    setTabs((current) => [...current, tab])
    setActiveId(tab.id)
  }

  const newQuery = (record: DbConnectionRecord, session: DbSession, database?: string, ref?: DbTableRef) => {
    const tab: DbTab = {
      id: newId(), kind: "query", title: ref ? `${ref.table} 查询` : `${record.name} 查询`, connectionId: record.id, sessionId: session.sessionId,
      query: { sql: ref ? selectAll(record.type, ref) : "", database: database ?? (session.database || undefined), result: null, error: "" }
    }
    setTabs((current) => [...current, tab])
    setActiveId(tab.id)
  }

  const closeTab = (id: string) => setTabs((current) => {
    const index = current.findIndex((tab) => tab.id === id)
    const next = current.filter((tab) => tab.id !== id)
    if (id === activeId) setActiveId(next[Math.min(index, next.length - 1)]?.id ?? "")
    return next
  })

  const remove = async (record: DbConnectionRecord) => {
    try {
      await disconnect(record)
      setConnections(await window.electronAPI.connections.deleteDb(record.id))
      setRemoving(null)
    } catch (error) {
      toast.error(connectionError(error))
    }
  }

  const active = tabs.find((tab) => tab.id === activeId)
  const connectedRecord = (active && connections.find((item) => item.id === active.connectionId)) ?? connections.find((item) => sessions[item.id])
  const quickQuery = () => { if (connectedRecord && sessions[connectedRecord.id]) newQuery(connectedRecord, sessions[connectedRecord.id]) }

  return (
    <div className="dev-tool-page flex h-full min-h-0 min-w-0 flex-col">
      <SecretDialog request={prompt.request} onResolve={prompt.settle} />
      {editor !== undefined && <DbFormDialog record={editor} sshList={sshList} onClose={() => setEditor(undefined)} onSaved={(list) => setConnections(list)} />}
      <ConfirmDialog open={!!removing} onOpenChange={(value) => { if (!value) setRemoving(null) }} title="删除数据库连接" description={`确定删除“${removing?.name ?? ""}”吗？已保存的密码也会一并删除，数据库本身不受影响。`} confirmText="删除" onConfirm={() => removing && void remove(removing)} />
      <header className="tool-page-header">
        <span className="tool-page-brand"><Database size={16} /></span>
        <div className="tool-page-heading">
          <h2>数据库</h2>
          <p>PostgreSQL · MySQL / MariaDB · SQLite，支持 SSH 隧道</p>
        </div>
        <div className="tool-page-actions">
          <Button size="sm" variant="outline" disabled={!connectedRecord || !sessions[connectedRecord.id]} onClick={quickQuery}><FileCode2 size={14} />新建查询</Button>
          <Button size="sm" variant="outline" onClick={() => setEditor(null)}><Plus size={14} />新建连接</Button>
        </div>
      </header>
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel id="db-tree" defaultSize="260px" minSize="200px" maxSize="45%">
          <ScrollArea className="h-full bg-stone-50/60 dark:bg-transparent">
            <DbTree
              connections={connections} sessions={sessions} connectingId={connectingId}
              onConnect={connect} onDisconnect={(record) => void disconnect(record)} onEdit={setEditor} onDelete={setRemoving}
              onOpenTable={openTable} onNewQuery={newQuery} onDatabases={(sessionId, list) => setDatabases((current) => ({ ...current, [sessionId]: list }))}
            />
          </ScrollArea>
        </ResizablePanel>
        <ResizableHandle aria-label="调整连接列表宽度" />
        <ResizablePanel id="db-main" minSize="320px">
          <section className="flex h-full min-w-0 flex-col">
            {tabs.length > 0 && (
              <div role="tablist" aria-label="数据库标签" className="flex shrink-0 items-center gap-1 overflow-x-auto border-b px-2 py-1">
                {tabs.map((tab) => (
                  <div key={tab.id} role="tab" aria-selected={tab.id === activeId} tabIndex={0} onClick={() => setActiveId(tab.id)} onKeyDown={(event) => { if (event.key === "Enter") setActiveId(tab.id) }}
                    className={`flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs ${tab.id === activeId ? "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-400" : "text-stone-500 hover:bg-stone-100 dark:hover:bg-white/10"}`}>
                    {tab.kind === "query" ? <FileCode2 className="size-3.5" /> : <Table2 className="size-3.5" />}
                    <span className="max-w-36 truncate">{tab.title}</span>
                    <button type="button" aria-label="关闭标签" className="rounded p-0.5 hover:bg-stone-200 dark:hover:bg-white/10" onClick={(event) => { event.stopPropagation(); closeTab(tab.id) }}><X className="size-3" /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="min-h-0 flex-1">
              {active?.kind === "query" && (
                <QueryTab key={active.id} sessionId={active.sessionId} databases={databases[active.sessionId] ?? []} state={active.query}
                  onChange={(patch) => setTabs((current) => current.map((tab) => (tab.id === active.id && tab.kind === "query" ? { ...tab, query: { ...tab.query, ...patch } } : tab)))} />
              )}
              {active?.kind === "table" && <TableTab key={active.id} sessionId={active.sessionId} tableRef={active.tableRef} />}
              {!active && (
                <DbHome connections={connections} sessions={sessions} connectingId={connectingId} sshList={sshList}
                  onConnect={(record) => void connect(record)} onNew={() => setEditor(null)} onEdit={setEditor} onDelete={setRemoving} />
              )}
            </div>
          </section>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}
