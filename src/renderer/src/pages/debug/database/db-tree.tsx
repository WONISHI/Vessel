import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { toast } from "@/components/ui/sonner"
import type { DbConnectionRecord, DbTableInfo, DbTableRef } from "@vessel/type"
import { ChevronRight, Database, FileCode2, Folder, LoaderCircle, Pencil, Plug, PlugZap, RefreshCw, Table2, Trash2, Eye } from "lucide-react"
import { useState, type ReactNode } from "react"
import { EmptyState } from "../connections/empty-state"
import { connectionError } from "../connections/error-text"

export interface DbSession {
  sessionId: string
  database: string
}

interface DbTreeProps {
  connections: DbConnectionRecord[]
  sessions: Record<string, DbSession>
  connectingId: string
  onConnect: (record: DbConnectionRecord) => Promise<DbSession | null>
  onDisconnect: (record: DbConnectionRecord) => void
  onEdit: (record: DbConnectionRecord) => void
  onDelete: (record: DbConnectionRecord) => void
  onOpenTable: (record: DbConnectionRecord, session: DbSession, ref: DbTableRef) => void
  onNewQuery: (record: DbConnectionRecord, session: DbSession, database?: string, ref?: DbTableRef) => void
  onDatabases: (sessionId: string, databases: string[]) => void
}

const TYPE_LABEL = { postgresql: "PostgreSQL", mysql: "MySQL", sqlite: "SQLite" } as const

/** Connection → database → (schema →) table tree with lazy loading. */
export function DbTree(props: DbTreeProps) {
  const { connections, sessions, connectingId } = props
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [databases, setDatabases] = useState<Record<string, string[]>>({})
  const [tables, setTables] = useState<Record<string, DbTableInfo[]>>({})
  const [loading, setLoading] = useState<Set<string>>(new Set())

  const flip = (key: string, open?: boolean) => setExpanded((current) => {
    const next = new Set(current)
    if (open ?? !next.has(key)) next.add(key); else next.delete(key)
    return next
  })
  const track = async (key: string, work: () => Promise<void>) => {
    setLoading((current) => new Set(current).add(key))
    try { await work() } catch (error) { toast.error(connectionError(error)) } finally { setLoading((current) => { const next = new Set(current); next.delete(key); return next }) }
  }

  const loadTables = (session: DbSession, database: string) => track(`d:${session.sessionId}:${database}`, async () => {
    const list = await window.electronAPI.connections.dbTables(session.sessionId, database)
    setTables((current) => ({ ...current, [`${session.sessionId}:${database}`]: list }))
    flip(`d:${session.sessionId}:${database}`, true)
  })

  const loadDatabases = (record: DbConnectionRecord, session: DbSession) => track(`c:${record.id}`, async () => {
    const list = await window.electronAPI.connections.dbDatabases(session.sessionId)
    setDatabases((current) => ({ ...current, [session.sessionId]: list }))
    props.onDatabases(session.sessionId, list)
    flip(`c:${record.id}`, true)
    const initial = list.length === 1 ? list[0] : list.find((name) => name === session.database)
    if (initial) await loadTables(session, initial)
  })

  const toggleConnection = async (record: DbConnectionRecord) => {
    const key = `c:${record.id}`
    if (expanded.has(key)) { flip(key, false); return }
    const session = sessions[record.id] ?? (await props.onConnect(record))
    if (session) await loadDatabases(record, session)
  }

  const toggleDatabase = async (session: DbSession, database: string) => {
    const key = `d:${session.sessionId}:${database}`
    if (expanded.has(key)) { flip(key, false); return }
    await loadTables(session, database)
  }

  const row = (depth: number, key: string, icon: ReactNode, label: ReactNode, opts: { open?: boolean; busy?: boolean; onClick?: () => void; onDoubleClick?: () => void; muted?: string; menu?: ReactNode; chevron?: boolean }) => {
    const content = (
      <div role="treeitem" aria-expanded={opts.chevron ? opts.open : undefined} tabIndex={0} style={{ paddingLeft: 6 + depth * 14 }}
        className="flex h-7 cursor-pointer items-center gap-1.5 rounded pr-2 text-xs hover:bg-stone-200/60 dark:hover:bg-white/10"
        onClick={opts.onClick} onDoubleClick={opts.onDoubleClick} onKeyDown={(event) => { if (event.key === "Enter") opts.onClick?.() }}>
        {opts.chevron ? <ChevronRight className={`size-3 shrink-0 text-stone-400 transition-transform ${opts.open ? "rotate-90" : ""}`} /> : <span className="size-3 shrink-0" />}
        {opts.busy ? <LoaderCircle className="size-3.5 shrink-0 animate-spin text-green-600" /> : icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {opts.muted && <span className="shrink-0 text-[10px] text-muted-foreground">{opts.muted}</span>}
      </div>
    )
    if (!opts.menu) return <div key={key}>{content}</div>
    return (
      <ContextMenu key={key}>
        <ContextMenuTrigger asChild>{content}</ContextMenuTrigger>
        <ContextMenuContent className="w-48">{opts.menu}</ContextMenuContent>
      </ContextMenu>
    )
  }

  const renderTables = (record: DbConnectionRecord, session: DbSession, database: string, depth: number): ReactNode => {
    const list = tables[`${session.sessionId}:${database}`] ?? []
    const nodes: ReactNode[] = []
    const renderTable = (item: DbTableInfo, level: number) => {
      const ref: DbTableRef = { database: record.type === "sqlite" ? undefined : database, schema: item.schema, table: item.name }
      nodes.push(row(level, `t:${session.sessionId}:${database}:${item.schema ?? ""}:${item.name}`, item.type === "view" ? <Eye className="size-3.5 shrink-0 text-sky-500" /> : <Table2 className="size-3.5 shrink-0 text-green-600" />, item.name, {
        onDoubleClick: () => props.onOpenTable(record, session, ref),
        onClick: () => {},
        menu: <>
          <ContextMenuItem onSelect={() => props.onOpenTable(record, session, ref)}><Table2 />查看数据</ContextMenuItem>
          <ContextMenuItem onSelect={() => props.onNewQuery(record, session, database, ref)}><FileCode2 />新建查询</ContextMenuItem>
        </>
      }))
    }
    const schemas = [...new Set(list.map((item) => item.schema).filter((name): name is string => !!name))]
    if (schemas.length) {
      for (const schema of schemas) {
        const key = `s:${session.sessionId}:${database}:${schema}`
        const open = !expanded.has(`!${key}`)
        nodes.push(row(depth, key, <Folder className="size-3.5 shrink-0 text-amber-500" />, schema, { chevron: true, open, onClick: () => flip(`!${key}`) }))
        if (open) list.filter((item) => item.schema === schema).forEach((item) => renderTable(item, depth + 1))
      }
    } else list.forEach((item) => renderTable(item, depth))
    if (!list.length) nodes.push(<p key="empty" style={{ paddingLeft: 24 + depth * 14 }} className="py-1 text-[11px] text-muted-foreground">没有表</p>)
    return nodes
  }

  return (
    <div role="tree" className="p-1">
      {connections.length === 0 && <EmptyState compact icon={Database} title="还没有连接" description="点击右上角“新建连接”添加数据库" />}
      {connections.map((record) => {
        const session = sessions[record.id]
        const key = `c:${record.id}`
        const open = expanded.has(key) && !!session
        return (
          <div key={record.id}>
            {row(0, key, session ? <PlugZap className="size-3.5 shrink-0 text-green-600" /> : <Plug className="size-3.5 shrink-0 text-stone-400" />, record.name, {
              chevron: true, open, busy: connectingId === record.id || loading.has(key), muted: TYPE_LABEL[record.type],
              onClick: () => void toggleConnection(record),
              menu: <>
                {session
                  ? <>
                    <ContextMenuItem onSelect={() => props.onNewQuery(record, session)}><FileCode2 />新建查询</ContextMenuItem>
                    <ContextMenuItem onSelect={() => void loadDatabases(record, session)}><RefreshCw />刷新</ContextMenuItem>
                    <ContextMenuItem onSelect={() => { flip(key, false); props.onDisconnect(record) }}><PlugZap />断开连接</ContextMenuItem>
                  </>
                  : <ContextMenuItem onSelect={() => void toggleConnection(record)}><Plug />连接</ContextMenuItem>}
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => props.onEdit(record)}><Pencil />编辑</ContextMenuItem>
                <ContextMenuItem onSelect={() => props.onDelete(record)}><Trash2 />删除</ContextMenuItem>
              </>
            })}
            {open && session && (databases[session.sessionId] ?? []).map((name) => {
              const dbKey = `d:${session.sessionId}:${name}`
              const dbOpen = expanded.has(dbKey)
              return (
                <div key={name}>
                  {row(1, dbKey, <Database className="size-3.5 shrink-0 text-amber-500" />, name, {
                    chevron: true, open: dbOpen, busy: loading.has(dbKey), onClick: () => void toggleDatabase(session, name),
                    menu: <>
                      <ContextMenuItem onSelect={() => props.onNewQuery(record, session, name)}><FileCode2 />新建查询</ContextMenuItem>
                      <ContextMenuItem onSelect={() => void loadTables(session, name)}><RefreshCw />刷新</ContextMenuItem>
                    </>
                  })}
                  {dbOpen && renderTables(record, session, name, 2)}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
