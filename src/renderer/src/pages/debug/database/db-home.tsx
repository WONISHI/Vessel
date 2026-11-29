import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { DbConnectionRecord, DbType, SshConnectionRecord } from "@vessel/type"
import { Database, FileText, KeyRound, LoaderCircle, Pencil, Plus, ShieldCheck, Trash2, Waypoints } from "lucide-react"
import type { ReactNode } from "react"
import { EmptyState } from "../connections/empty-state"

const TYPES: Record<DbType, { label: string; gradient: string }> = {
  postgresql: { label: "PostgreSQL", gradient: "from-sky-500 to-blue-600" },
  mysql: { label: "MySQL / MariaDB", gradient: "from-amber-500 to-orange-600" },
  sqlite: { label: "SQLite", gradient: "from-teal-500 to-cyan-600" }
}
const backdrop = "bg-gradient-to-b from-stone-50/80 to-transparent dark:from-white/[0.02]"

const target = (item: DbConnectionRecord) => item.type === "sqlite" ? item.filePath : `${item.host}:${item.port}${item.database ? ` / ${item.database}` : ""}`

/** Landing area of the database tool: feature cards before the first connection, then a card per saved connection. */
export function DbHome({ connections, sessions, connectingId, sshList, onConnect, onNew, onEdit, onDelete }: {
  connections: DbConnectionRecord[]
  sessions: Record<string, unknown>
  connectingId: string
  sshList: SshConnectionRecord[]
  onConnect: (record: DbConnectionRecord) => void
  onNew: () => void
  onEdit: (record: DbConnectionRecord) => void
  onDelete: (record: DbConnectionRecord) => void
}) {
  if (!connections.length) {
    const features: [typeof Database, string, string][] = [[Database, "多种数据库", "PostgreSQL、MySQL、SQLite"], [Waypoints, "SSH 隧道", "经跳板机安全访问"], [ShieldCheck, "安全存储", "钥匙串加密保存密码"]]
    return (
      <div className={`grid h-full place-items-center overflow-auto ${backdrop}`}>
        <div>
          <EmptyState icon={Database} title="连接你的第一个数据库" description="保存连接后点击卡片即可连接，在左侧浏览库表，右键新建查询。" action={<Button className="bg-green-600 text-white hover:bg-green-700" onClick={onNew}><Plus size={14} />新建数据库连接</Button>} />
          <div className="mx-auto mt-2 grid max-w-xl grid-cols-3 gap-3 px-6">
            {features.map(([Icon, title, text]) => (
              <div key={title} className="rounded-xl border bg-card p-3 text-center"><Icon className="mx-auto mb-1.5 size-4 text-green-600" /><p className="text-xs font-medium">{title}</p><p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{text}</p></div>
            ))}
          </div>
        </div>
      </div>
    )
  }
  const sshName = (id: string) => sshList.find((item) => item.id === id)?.name
  const badge = "inline-flex items-center gap-1 rounded-full px-2 py-0.5"
  return (
    <ScrollArea className={`h-full ${backdrop}`}>
      <div className="mx-auto max-w-3xl px-8 py-8">
        <h3 className="text-base font-semibold">选择一个数据库</h3>
        <p className="mb-5 mt-1 text-xs text-muted-foreground">点击卡片连接，也可以在左侧展开浏览库表</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {connections.map((item) => {
            const meta = TYPES[item.type]
            const tunnel = item.sshId ? sshName(item.sshId) : undefined
            const connecting = connectingId === item.id
            const action = (label: string, icon: ReactNode, danger: boolean, run: () => void) => (
              <button type="button" aria-label={label} data-title={label} onClick={(event) => { event.stopPropagation(); run() }}
                className={`rounded p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-white/10 ${danger ? "hover:!bg-red-50 hover:text-red-500 dark:hover:!bg-red-500/10" : "hover:text-stone-700 dark:hover:text-stone-200"}`}>{icon}</button>
            )
            return (
              <div key={item.id} role="button" tabIndex={0} aria-label={`连接 ${item.name}`} onClick={() => onConnect(item)} onKeyDown={(event) => { if (event.key === "Enter") onConnect(item) }}
                className="group relative cursor-pointer rounded-xl border bg-card p-4 transition hover:-translate-y-0.5 hover:border-green-400/60 hover:shadow-md dark:hover:shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br ${meta.gradient} text-white shadow-sm`}>{connecting ? <LoaderCircle className="size-5 animate-spin" /> : item.type === "sqlite" ? <FileText className="size-5" /> : <Database className="size-5" />}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{item.name}</div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground" title={target(item)}>{item.type === "sqlite" ? target(item) : `${item.username ? `${item.username}@` : ""}${target(item)}`}</div>
                  </div>
                  {sessions[item.id] ? <span className="mt-1 size-2 shrink-0 rounded-full bg-green-500" aria-label="已连接" /> : null}
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-[11px]">
                  <span className={`${badge} bg-stone-100 text-stone-600 dark:bg-white/10 dark:text-stone-300`}>{meta.label}</span>
                  {tunnel && <span className={`${badge} bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300`}><Waypoints className="size-3" />{tunnel}</span>}
                  {item.secretSaved && <span className={`${badge} bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-400`}><KeyRound className="size-3" />已加密保存</span>}
                  <span className="ml-auto flex opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                    {action("编辑", <Pencil className="size-3.5" />, false, () => onEdit(item))}
                    {action("删除", <Trash2 className="size-3.5" />, true, () => onDelete(item))}
                  </span>
                </div>
              </div>
            )
          })}
          <button type="button" onClick={onNew} className="grid min-h-[104px] place-items-center rounded-xl border-2 border-dashed text-xs text-muted-foreground transition hover:border-green-400 hover:bg-green-50/50 hover:text-green-700 dark:hover:bg-green-500/10 dark:hover:text-green-400">
            <span className="flex flex-col items-center gap-1.5"><Plus className="size-5" />新建连接</span>
          </button>
        </div>
      </div>
    </ScrollArea>
  )
}
