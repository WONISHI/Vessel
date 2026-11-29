import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { BookmarksSheet } from "@/pages/browser/components/bookmark-bar/components/bookmarks-sheet"
import type { ImportedBookmark } from "@/pages/browser/components/bookmark-bar/components/bookmark-import"
import { BookmarkIcon } from "@/pages/browser/components/bookmark-bar/components/bookmark-icon"
import { ChevronsRight, Copy, ExternalLink, RotateCcw, SquarePlus, Trash2 } from "lucide-react"
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react"

/** Renders the bookmark bar component. */
export function BookmarkBar({ items, onNavigate, onOpenNewTab, onRemove, onReset, onImport, siteColor }: { onImport?: (items: ImportedBookmark[]) => void; siteColor?: string; items: { url: string; title: string; favicon?: string }[]; onNavigate: (url: string) => void; onOpenNewTab?: (url: string) => void; onRemove?: (url: string) => void; onReset?: () => void }) {
  const container = useRef<HTMLDivElement>(null),
    measure = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState(items.length),
    [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    /** Refreshes the current state. */
    const update = () => {
      const width = container.current?.clientWidth ?? 0
      const widths = Array.from(measure.current?.children ?? []).map((node) => node.getBoundingClientRect().width + 8)
      let used = 0,
        visible = 0
      for (const value of widths) {
        if (used + value > width - 32 - 36) break
        used += value
        visible++
      }
      setCount(visible)
    }
    const observer = new ResizeObserver(update)
    if (container.current) observer.observe(container.current)
    update()
    return () => observer.disconnect()
  }, [items])

  /** Performs the button operation. */
  const button = (item: (typeof items)[number], hidden = false) => {
    const btn = (
      <button
        key={item.url}
        data-title={`${item.title}\n${item.url}`}
        tabIndex={hidden ? -1 : undefined}
        onClick={() => {
          onNavigate(item.url)
          setOpen(false)
        }}
        className="browser-bookmark-button flex max-w-40 shrink-0 items-center gap-1.5 rounded px-1.5 py-1 text-xs transition-colors duration-150 hover:bg-stone-100"
      >
        <BookmarkIcon
          url={item.url}
          favicon={item.favicon}
        />
        <span className="truncate">{item.title}</span>
      </button>
    )

    if (hidden) return btn

    return (
      <ContextMenu key={item.url}>
        <ContextMenuTrigger asChild>{btn}</ContextMenuTrigger>
        <ContextMenuContent data-browser-site-menu="" style={siteColor ? { "--browser-site-color": siteColor } as CSSProperties : undefined} className="w-44 text-xs">
          <ContextMenuItem onSelect={() => onNavigate(item.url)}>
            <ExternalLink className="mr-2 size-3.5" />
            打开链接
          </ContextMenuItem>
          {onOpenNewTab && <ContextMenuItem onSelect={() => { onOpenNewTab(item.url); setOpen(false) }}><SquarePlus className="mr-2 size-3.5" />在新标签页打开</ContextMenuItem>}
          <ContextMenuItem onSelect={() => void navigator.clipboard.writeText(item.url)}>
            <Copy className="mr-2 size-3.5" />
            复制链接
          </ContextMenuItem>
          {onRemove && (
            <ContextMenuItem
              onSelect={() => onRemove(item.url)}
              className="text-red-600 focus:text-red-600"
            >
              <Trash2 className="mr-2 size-3.5" />
              删除书签
            </ContextMenuItem>
          )}
          {onReset && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={onReset}>
                <RotateCcw className="mr-2 size-3.5" />
                恢复初始书签
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
    )
  }

  return (
    <div
      ref={container}
      className="browser-bookmarks relative min-w-0 overflow-hidden"
    >
      <div
        ref={measure}
        aria-hidden
        className="pointer-events-none invisible absolute flex gap-2 whitespace-nowrap"
      >
        {items.map((item) => button(item, true))}
      </div>
      {items.slice(0, count).map((item) => button(item))}
      <button
        type="button"
        className="ml-auto grid size-6 shrink-0 place-items-center rounded text-stone-500 hover:!bg-stone-100 hover:!text-stone-700"
        aria-label="全部书签"
        data-title="全部书签"
        onClick={() => setOpen(true)}
      >
        <ChevronsRight size={16} />
      </button>
      <BookmarksSheet open={open} onOpenChange={setOpen} items={items} onNavigate={onNavigate} onOpenNewTab={onOpenNewTab} onRemove={onRemove} onImport={onImport} />
    </div>
  )
}
