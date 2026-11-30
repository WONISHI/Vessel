import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/sonner"
import type { ApiHistoryRecord } from "@vessel/type"
import { History, LoaderCircle, Search, Trash2, X } from "lucide-react"
import { useMemo, useState } from "react"

const METHOD_COLOR: Record<string, string> = { GET: "text-green-600", POST: "text-amber-600", PUT: "text-blue-600", PATCH: "text-violet-600", DELETE: "text-red-600" }
const short = (method: string) => (method === "DELETE" ? "DEL" : method === "OPTIONS" ? "OPT" : method)
const PAGE_SIZE = 60

function dayLabel(time: number) {
  const date = new Date(time)
  const diff = Math.round((new Date(new Date().toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86400000)
  return diff === 0 ? "今天" : diff === 1 ? "昨天" : `${date.getMonth() + 1}月${date.getDate()}日`
}

/** Request history in a side sheet (opened from the page tools menu): searchable, grouped by day, rendered in pages. */
export function ApiHistorySheet({ open, onOpenChange, history, loading, onOpen, onChange }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  history: ApiHistoryRecord[]
  loading: boolean
  onOpen: (entry: ApiHistoryRecord) => void
  onChange: (history: ApiHistoryRecord[]) => void
}) {
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [confirmClear, setConfirmClear] = useState(false)
  const api = window.electronAPI.apiClient
  const entries = useMemo(() => {
    const text = query.trim().toLowerCase()
    const seen = new Set<string>()
    return history.filter((entry) => {
      const key = `${entry.method.toUpperCase()} ${entry.url}`
      if (seen.has(key) || (text && !entry.url.toLowerCase().includes(text))) return false
      seen.add(key)
      return true
    })
  }, [history, query])
  const groups = useMemo(() => {
    const result: { label: string; items: ApiHistoryRecord[] }[] = []
    for (const entry of entries.slice(0, limit)) {
      const label = dayLabel(entry.createdAt)
      const group = result.at(-1)
      if (group?.label === label) group.items.push(entry)
      else result.push({ label, items: [entry] })
    }
    return result
  }, [entries, limit])
  const action = "flex size-7 shrink-0 items-center justify-center rounded-md text-stone-500 hover:!bg-stone-100 hover:!text-stone-500 disabled:opacity-30 dark:text-stone-300 dark:hover:!bg-white/10"

  return (
    <>
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" showCloseButton={false} className="z-[250] flex w-[380px] flex-col gap-0 p-0 sm:max-w-sm">
        <div className="shrink-0 border-b px-3.5 pb-2.5 pt-3.5">
          <div className="mb-3 flex items-center gap-2">
            <History size={16} className="text-amber-500" />
            <SheetTitle className="text-sm font-semibold">请求历史</SheetTitle>
            <span className="rounded-full bg-stone-100 px-1.5 text-[11px] font-semibold text-stone-500 dark:bg-white/10 dark:text-stone-300">{entries.length}</span>
            <div className="ml-auto flex gap-1">
              <button type="button" className={action} aria-label="清空历史" data-title="清空历史" disabled={!history.length}
                onClick={() => setConfirmClear(true)}><Trash2 size={14} /></button>
              <button type="button" className={action} aria-label="关闭请求历史" onClick={() => onOpenChange(false)}><X size={16} /></button>
            </div>
          </div>
          <SheetDescription className="sr-only">查看、搜索和重新打开请求历史。</SheetDescription>
          <div className="flex h-8 items-center gap-1.5 rounded-md border bg-stone-50 px-2 dark:bg-white/5">
            <Search size={14} className="text-stone-400" />
            <input value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE_SIZE) }} aria-label="搜索历史 URL" placeholder="搜索历史 URL…" className="min-w-0 flex-1 border-0 bg-transparent text-xs outline-none placeholder:text-stone-400" />
          </div>
        </div>
        <ScrollArea className="min-h-0 flex-1 py-1 [&_[data-radix-scroll-area-viewport]>div]:!block">
          {loading && !history.length && (
            <div role="status" aria-label="正在加载历史…" className="space-y-1.5 px-3.5 py-3">
              <div className="flex items-center gap-2 pb-1 text-[11px] text-stone-400"><LoaderCircle className="size-3.5 animate-spin text-amber-500" />正在加载历史…</div>
              {[72, 58, 84, 64, 76, 52].map((width, index) => <Skeleton key={index} className="h-6" style={{ width: `${width}%` }} />)}
            </div>
          )}
          {!loading && !entries.length && <p className="px-3 py-10 text-center text-xs text-stone-400">{query ? "没有匹配的历史" : "暂无请求历史"}</p>}
          {groups.map((group) => (
            <section key={group.label} className="mb-1">
              <div className="px-3.5 pb-1 pt-2 text-[11px] font-semibold text-stone-400">{group.label}</div>
              {group.items.map((entry) => (
                <div key={entry.id} className="group mx-1.5 flex items-center gap-1 rounded-md pr-1 hover:bg-stone-100 focus-within:bg-stone-100 dark:hover:bg-white/10 dark:focus-within:bg-white/10">
                  <button type="button" aria-label={`打开 ${entry.method} ${entry.url}`} onClick={() => { onOpen(entry); onOpenChange(false) }} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs">
                    <span className={`w-9 shrink-0 text-[10px] font-bold ${METHOD_COLOR[entry.method.toUpperCase()] ?? "text-blue-600"}`}>{short(entry.method.toUpperCase())}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-stone-600 dark:text-stone-300" title={entry.url}>{entry.url.replace(/^https?:\/\//, "")}</span>
                    <span className={`shrink-0 text-[10px] font-semibold ${entry.status >= 200 && entry.status < 300 ? "text-green-600" : entry.status === 0 ? "text-red-500" : "text-amber-600"}`}>{entry.status || "ERR"}</span>
                  </button>
                  <button type="button" aria-label="删除这条历史" data-title="删除" className="rounded p-1 text-stone-400 opacity-0 hover:!bg-stone-200 hover:!text-red-500 group-hover:opacity-100 group-focus-within:opacity-100 dark:hover:!bg-white/15"
                    onClick={() => void api.deleteHistoryRequest(entry.method, entry.url).then(() => onChange(history.filter((item) => item.method.toUpperCase() !== entry.method.toUpperCase() || item.url !== entry.url))).catch((error) => toast.error(String(error)))}><Trash2 size={13} /></button>
                </div>
              ))}
            </section>
          ))}
          {entries.length > limit && <button type="button" className="mx-auto my-2 block rounded-md border px-3 py-1 text-xs text-stone-500 hover:!bg-stone-100 dark:hover:!bg-white/10" onClick={() => setLimit((value) => value + PAGE_SIZE)}>加载更多（还有 {entries.length - limit} 条）</button>}
        </ScrollArea>
      </SheetContent>
    </Sheet>
    <ConfirmDialog open={confirmClear} onOpenChange={setConfirmClear} title="清空历史" description="确定清空全部请求历史吗？" confirmText="清空" onConfirm={() => api.clearHistory().then(() => { onChange([]); setConfirmClear(false) }).catch((error) => toast.error(String(error)))} />
    </>
  )
}
