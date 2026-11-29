import { toast } from "@/components/ui/sonner"
import { Sheet, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useDialogLayout } from "@/features/layout/use-dialog-layout"
import { BrowserSheetContent as SheetContent } from "@/pages/browser/components/browser-sheet"
import { BookmarkIcon } from "@/pages/browser/components/bookmark-bar/components/bookmark-icon"
import { bookmarkKey, parseBookmarkHtml, type ImportedBookmark } from "@/pages/browser/components/bookmark-bar/components/bookmark-import"
import { matchesShortcut } from "@vessel/utils"
import { Bookmark, Copy, Search, SquarePlus, Trash2, Upload, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

type Item = { url: string; title: string; favicon?: string }
const PAGE_SIZE = 60
const MAX_IMPORT_BYTES = 10 * 1024 * 1024
const hostOf = (url: string) => { try { return new URL(url).host } catch { return url } }

/** Every bookmark in a side sheet: searchable, rendered lazily as the list is scrolled, with HTML import. */
export function BookmarksSheet({ open, onOpenChange, items, onNavigate, onOpenNewTab, onRemove, onImport }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: Item[]
  onNavigate: (url: string) => void
  onOpenNewTab?: (url: string) => void
  onRemove?: (url: string) => void
  onImport?: (items: ImportedBookmark[]) => void
}) {
  const layout = useDialogLayout(true)
  const [query, setQuery] = useState("")
  const [paging, setPaging] = useState({ key: "", value: PAGE_SIZE })
  const [importing, setImporting] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const file = useRef<HTMLInputElement>(null)
  // A state-backed ref: the sheet content mounts through a portal, possibly after the first effect run.
  const [sentinel, setSentinel] = useState<HTMLDivElement | null>(null)
  const pageKey = `${open}:${query}`
  const limit = paging.key === pageKey ? paging.value : PAGE_SIZE

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase()
    return text ? items.filter((item) => `${item.title} ${item.url}`.toLowerCase().includes(text)) : items
  }, [items, query])
  const visible = filtered.slice(0, limit)
  const hasMore = visible.length < filtered.length

  useEffect(() => {
    if (!sentinel || !hasMore) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setPaging({ key: pageKey, value: Math.min(limit + PAGE_SIZE, filtered.length) })
    }, { threshold: 0.1 })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [sentinel, hasMore, limit, pageKey, filtered.length])

  const importFile = async (picked: File) => {
    if (!onImport || importing) return
    setImporting(true)
    try {
      if (picked.size > MAX_IMPORT_BYTES) throw new Error("书签文件不能超过 10 MB")
      const parsed = parseBookmarkHtml(await picked.text())
      if (!parsed.length) { toast.error("没有找到可导入的书签", { description: "请选择浏览器导出的书签 HTML 文件" }); return }
      const known = new Set(items.map((item) => bookmarkKey(item.url)))
      const fresh = parsed.filter((item) => !known.has(bookmarkKey(item.url)))
      if (fresh.length) onImport(fresh)
      toast.success(`已导入 ${fresh.length} 个书签`, { description: fresh.length < parsed.length ? `跳过 ${parsed.length - fresh.length} 个重复书签` : undefined })
    } catch (error) {
      toast.error("导入书签失败", { description: error instanceof Error ? error.message : String(error) })
    } finally { setImporting(false) }
  }

  const actionClass = "flex size-7 shrink-0 items-center justify-center rounded-md text-stone-500 hover:!bg-[#f0efed] hover:!text-stone-500 disabled:opacity-30 dark:text-stone-300 dark:hover:!bg-white/10 dark:hover:!text-stone-100"
  const rowAction = "flex size-6 items-center justify-center rounded text-stone-400 hover:!bg-stone-200 hover:!text-stone-600 dark:hover:!bg-white/15 dark:hover:!text-stone-100"

  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="right" style={layout.sheetStyle} showOverlay={false} showCloseButton={false}
        onInteractOutside={(event) => event.preventDefault()}
        onKeyDown={(event) => { if (matchesShortcut(event, "find")) { event.preventDefault(); search.current?.focus() } }}
        className="z-[250] top-0 flex h-auto flex-col gap-0 overflow-hidden p-0 sm:max-w-sm"
      >
        <div className="shrink-0 border-b border-stone-100 px-3.5 pb-2.5 pt-3.5">
          <div className="mb-3 flex items-center gap-2">
            <Bookmark size={16} className="text-green-600" />
            <SheetTitle className="text-sm font-semibold">全部书签</SheetTitle>
            <span className="rounded-full bg-stone-100 px-1.5 text-[11px] font-semibold text-stone-500 dark:bg-white/10 dark:text-stone-300">{filtered.length}</span>
            <div className="ml-auto flex gap-1">
              {onImport && <button data-activity-button className={actionClass} aria-label="导入书签" data-title="导入书签（浏览器导出的 HTML 文件）" disabled={importing} onClick={() => file.current?.click()}><Upload size={14} /></button>}
              <button data-activity-button className={actionClass} aria-label="关闭全部书签" onClick={() => onOpenChange(false)}><X size={16} /></button>
            </div>
          </div>
          <SheetDescription className="sr-only">查看、搜索全部书签，并可从浏览器导出的 HTML 文件导入。</SheetDescription>
          <input hidden ref={file} type="file" accept=".html,.htm,text/html" aria-label="书签文件" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) void importFile(picked) }} />
          <div data-browser-field="" className="flex h-8 items-center gap-1.5 rounded-md border border-stone-200 bg-stone-50 px-2 transition-[border-color,box-shadow]">
            <Search size={14} className="text-stone-400" />
            <input ref={search} value={query} onChange={(event) => setQuery(event.target.value)} aria-label="搜索书签" placeholder="搜索书签…" className="min-w-0 flex-1 border-0 bg-transparent text-xs outline-none placeholder:text-stone-400" />
          </div>
        </div>
        <ScrollArea className="min-h-0 min-w-0 flex-1 py-1 [&_[data-radix-scroll-area-viewport]>div]:!block" type="auto">
          {!filtered.length && (
            <div className="flex flex-col items-center gap-3 p-8 text-center text-xs text-stone-400">
              <span>{query ? "没有匹配的书签" : "还没有书签"}</span>
              {!query && onImport && <button type="button" className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 px-3 py-1.5 text-stone-600 hover:!bg-stone-100" onClick={() => file.current?.click()}><Upload size={13} />导入书签</button>}
            </div>
          )}
          {visible.map((item) => (
            <div key={item.url} className="group mx-1.5 flex items-center gap-1 rounded-md pr-1 transition-colors hover:bg-stone-100 focus-within:bg-stone-100 dark:hover:bg-white/10 dark:focus-within:bg-white/10">
              <button type="button" aria-label={`打开书签 ${item.title}`} onClick={() => { onNavigate(item.url); onOpenChange(false) }} className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-stone-100 dark:bg-white/10"><BookmarkIcon url={item.url} favicon={item.favicon} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-stone-800 dark:text-stone-100">{item.title}</span>
                  <span className="block truncate text-[11px] text-stone-400">{hostOf(item.url)}</span>
                </span>
              </button>
              <span className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                {onOpenNewTab && <button type="button" aria-label="在新标签页打开" data-title="在新标签页打开" className={rowAction} onClick={() => { onOpenNewTab(item.url); onOpenChange(false) }}><SquarePlus size={13} /></button>}
                <button type="button" aria-label="复制链接" data-title="复制链接" className={rowAction} onClick={() => void navigator.clipboard.writeText(item.url).then(() => toast.success("链接已复制"), () => toast.error("复制失败，请重试"))}><Copy size={13} /></button>
                {onRemove && <button type="button" aria-label="删除书签" data-title="删除书签" className={`${rowAction} hover:!text-red-500`} onClick={() => onRemove(item.url)}><Trash2 size={13} /></button>}
              </span>
            </div>
          ))}
          {hasMore && <div ref={setSentinel} aria-hidden="true" className="h-6" />}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}
