import { BrowserSheetContent as SheetContent } from "@/pages/browser/components/browser-sheet"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useDialogLayout } from "@/features/layout/use-dialog-layout"
import { Sheet, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { PAGE_SIZE, groupHistory } from "@/pages/browser/components/history-sheet/components/history-sheet-shared"
import { SiteIcon } from "@/pages/browser/components/history-sheet/components/site-icon"
import type { HistoryEntry } from "@vessel/type"
import { matchesShortcut } from "@vessel/utils"
import { Bookmark, ChevronDown, History, LoaderCircle, Search, Trash2, X } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { useEffect, useMemo, useRef, useState } from "react"

/** Renders the history sheet component. */
export function HistorySheet({ open, onOpenChange, entries, loading = false, onDelete, onNavigate }: { loading?: boolean; open: boolean; onOpenChange: (open: boolean) => void; entries: HistoryEntry[]; onDelete: (id: number | null) => void; onNavigate: (url: string) => void }) {
  const layout = useDialogLayout(true)
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE_SIZE)
  const input = useRef<HTMLInputElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)

  // 当搜索词或弹窗打开状态变更时重置分页
  useEffect(() => {
    setLimit(PAGE_SIZE)
  }, [query, open])

  // 1. 过滤全部匹配项
  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return entries
    return entries.filter((entry) => `${entry.title} ${entry.url}`.toLowerCase().includes(q))
  }, [entries, query])

  // 2. 截取当前分页可见条目
  const visibleEntries = useMemo(() => {
    return filteredEntries.slice(0, limit)
  }, [filteredEntries, limit])

  // 3. 对可见条目进行日期分组渲染
  const groups = useMemo(() => {
    return groupHistory(visibleEntries, "")
  }, [visibleEntries])

  const hasMore = visibleEntries.length < filteredEntries.length

  // 4. 滚到底部自动加载更多
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !hasMore) return
    const observer = new IntersectionObserver(
      (observerEntries) => {
        if (observerEntries[0].isIntersecting) {
          setLimit((prev) => Math.min(prev + PAGE_SIZE, filteredEntries.length))
        }
      },
      { threshold: 0.1 }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, filteredEntries.length])

  const actionClass = "flex size-7 shrink-0 items-center justify-center rounded-md text-stone-500 hover:!bg-[#f0efed] hover:!text-stone-500 disabled:opacity-30"

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      modal={false}
    >
      <SheetContent
        side="right"
        style={layout.sheetStyle}
        showOverlay={false}
        showCloseButton={false}
        onInteractOutside={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (matchesShortcut(event, "find")) {
            event.preventDefault()
            input.current?.focus()
          }
        }}
        className="z-[250] top-0 flex h-auto flex-col gap-0 overflow-hidden p-0 sm:max-w-sm"
      >
        <div className="shrink-0 border-b border-stone-100 px-3.5 pb-2.5 pt-3.5">
          <div className="mb-3 flex items-center gap-2">
            <History
              size={16}
              className="text-green-600"
            />
            <SheetTitle className="text-sm font-semibold">浏览历史</SheetTitle>
            <span className="rounded-full bg-stone-100 px-1.5 text-[11px] font-semibold text-stone-500">{loading && !entries.length ? <LoaderCircle className="size-3 animate-spin text-green-600" aria-hidden="true" /> : filteredEntries.length}</span>
            <div className="ml-auto flex gap-1">
              <button
                data-activity-button
                className={actionClass}
                aria-label="清空历史记录"
                disabled={!entries.length}
                onClick={() => onDelete(null)}
              >
                <Trash2 size={14} />
              </button>
              <button
                data-activity-button
                className={actionClass}
                aria-label="关闭浏览历史"
                onClick={() => onOpenChange(false)}
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <SheetDescription className="sr-only">仅保留最近 30 天的浏览记录，支持搜索和删除。</SheetDescription>
          <div data-browser-field="" className="flex h-8 items-center gap-1.5 rounded-md border border-stone-200 bg-stone-50 px-2 transition-[border-color,box-shadow]">
            <Search
              size={14}
              className="text-stone-400"
            />
            <input
              ref={input}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="搜索历史记录"
              placeholder="搜索历史记录…"
              className="min-w-0 flex-1 border-0 bg-transparent text-xs outline-none placeholder:text-stone-400"
            />
          </div>
        </div>
        <ScrollArea
          className="min-h-0 min-w-0 flex-1 py-1 [&_[data-radix-scroll-area-viewport]>div]:!block"
          type="auto"
        >
          {loading && !entries.length && (
            <div role="status" aria-label="正在加载浏览记录…" className="space-y-1 px-3.5 py-3">
              <div className="flex items-center gap-2 pb-2 text-[11px] text-stone-400"><LoaderCircle className="size-3.5 animate-spin text-green-600" />正在加载浏览记录…</div>
              {[72, 58, 84, 64, 76, 52, 80].map((width, index) => (
                <div key={index} className="flex items-center gap-2.5 py-1.5"><Skeleton className="size-5 shrink-0 rounded-md" /><div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-3" style={{ width: `${width}%` }} /><Skeleton className="h-2.5 w-2/5" /></div></div>
              ))}
            </div>
          )}
          {!groups.length && !(loading && !entries.length) && <p className="p-5 text-center text-xs text-stone-400">{query ? "没有匹配的浏览记录" : "暂无浏览记录"}</p>}
          {groups.map(([label, rows]) => (
            <section key={label}>
              <div className="sticky top-0 z-10 flex items-center gap-2 bg-white px-3.5 pb-1 pt-2 text-[11px] font-semibold text-stone-400">
                {label}
                <span className="h-px flex-1 bg-stone-100" />
              </div>
              {rows.map((entry) => (
                <div
                  key={entry.id}
                  data-dark-list-item
                  className="group flex min-w-0 max-w-full items-center gap-2 px-3.5 py-1.5 hover:bg-stone-50"
                >
                  <button
                    type="button"
                    aria-label={`打开记录 ${entry.title || entry.url}`}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => {
                      onNavigate(entry.url)
                      onOpenChange(false)
                    }}
                  >
                    <SiteIcon
                      key={`${entry.id}-${entry.favicon}`}
                      entry={entry}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="dark-list-title block truncate text-xs font-medium text-stone-800">{entry.title || entry.url}</span>
                      <span className="dark-list-description block truncate font-mono text-[11px] text-stone-400">{entry.url.replace(/^https?:\/\//, "")}</span>
                    </span>
                    {!!entry.bookmarked && (
                      <Bookmark
                        aria-label="已收藏"
                        size={12}
                        className="shrink-0 text-green-600"
                      />
                    )}
                    <time className="text-[10px] tabular-nums text-stone-300 group-hover:hidden group-focus-within:hidden">{new Date(entry.visitedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}</time>
                  </button>
                  <button
                    type="button"
                    data-activity-button
                    aria-label={`删除记录 ${entry.title}`}
                    className="hidden size-7 shrink-0 items-center justify-center rounded text-stone-500 hover:!bg-[#f0efed] hover:!text-stone-500 group-hover:flex group-focus-within:flex focus:flex"
                    onClick={() => onDelete(entry.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </section>
          ))}

          {/* 懒加载与加载更多 */}
          {hasMore && (
            <div
              ref={sentinelRef}
              className="px-3.5 py-3 text-center"
            >
              <button
                type="button"
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-stone-200 bg-stone-50 py-1.5 text-xs text-stone-600 transition-colors hover:border-green-300 hover:bg-green-50 hover:text-green-700"
                onClick={() => setLimit((prev) => Math.min(prev + PAGE_SIZE, filteredEntries.length))}
              >
                <ChevronDown className="size-3.5" />
                <span>加载更多 (还剩 {filteredEntries.length - visibleEntries.length} 条)</span>
              </button>
            </div>
          )}

          {!hasMore && filteredEntries.length > PAGE_SIZE && <div className="py-2.5 text-center text-[11px] text-stone-400">已加载全部 {filteredEntries.length} 条记录</div>}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}
