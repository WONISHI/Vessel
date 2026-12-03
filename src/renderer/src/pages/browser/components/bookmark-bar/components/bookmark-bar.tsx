import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { BookmarkIcon, type BookmarkIconResolved } from "@/pages/browser/components/bookmark-bar/components/bookmark-icon"
import { BookmarksSheet } from "@/pages/browser/components/bookmark-bar/components/bookmarks-sheet"
import { hasBookmarkDrag, hasGroupDrag, readBookmarkDrag, readGroupDrag, startBookmarkDrag, startGroupDrag } from "@/pages/browser/components/bookmark-bar/components/bookmark-drag"
import { GroupNameDialog } from "@/pages/browser/components/bookmark-bar/components/group-name-dialog"
import { bookmarkToken, createGroup, createSubgroup, deleteGroup, EMPTY_LAYOUT, moveGroupOnBar, moveOutOfGroup, moveToBar, moveToGroup, normalizeLayout, renameGroup, resolveBar, type BookmarkLayout, type GroupEntry } from "@/pages/browser/components/bookmark-bar/components/bookmark-layout"
import type { ImportedBookmark } from "@/pages/browser/components/bookmark-bar/components/bookmark-import"
import { BrowserSiteColorContext } from "@/pages/browser/components/browser-site-color-context"
import { effectiveSiteColor, siteAccentStyle } from "@/pages/browser/favicon-color"
import { ChevronRight, ChevronsRight, Copy, ExternalLink, Folder, FolderMinus, FolderPlus, Pencil, RotateCcw, SquarePlus, Trash2 } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react"

type Item = { url: string; title: string; favicon?: string }
type Props = {
  items: Item[]
  layout?: BookmarkLayout
  onLayoutChange?: (edit: (current: BookmarkLayout) => BookmarkLayout) => void
  onNavigate: (url: string) => void
  onOpenNewTab?: (url: string) => void
  onRemove?: (url: string) => void
  onReset?: () => void
  onImport?: (items: ImportedBookmark[]) => void
  siteColor?: string
  discoverIcons?: boolean
  onIconResolved?: BookmarkIconResolved
}

/** Renders the bookmark bar: bookmarks and groups in layout order, drag to reorder or group, overflow behind the pinned button. */
export function BookmarkBar({ items, layout: given, onLayoutChange, onNavigate, onOpenNewTab, onRemove, onReset, onImport, siteColor, discoverIcons = true, onIconResolved }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const layout = useMemo(() => given ?? normalizeLayout(EMPTY_LAYOUT, items.map((item) => item.url)), [given, items])
  const entries = useMemo(() => resolveBar(items, layout), [items, layout])
  const editable = !!onLayoutChange
  const [count, setCount] = useState(entries.length)
  const [open, setOpen] = useState(false)
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const [dropBefore, setDropBefore] = useState<string | null>(null)
  const [dropGroup, setDropGroup] = useState<string | null>(null)
  const [naming, setNaming] = useState<{ id?: string; initial?: string; parentId?: string } | null>(null)
  const edit = (change: (current: BookmarkLayout) => BookmarkLayout) => onLayoutChange?.(change)
  const menuStyle = siteColor ? siteAccentStyle(siteColor) : undefined

  useLayoutEffect(() => {
    const update = () => {
      const width = container.current?.clientWidth ?? 0
      const widths = Array.from(measure.current?.children ?? []).map((node) => node.getBoundingClientRect().width + 8)
      let used = 0
      let visible = 0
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
  }, [entries])

  const accept = (event: DragEvent) => editable && hasBookmarkDrag(event)
  const acceptGroup = (event: DragEvent) => editable && hasGroupDrag(event)
  const clearHints = () => { setDropBefore(null); setDropGroup(null); clearTimeout(hoverTimer.current) }
  const dropOnBar = (event: DragEvent, before?: string) => {
    if (!accept(event) && !acceptGroup(event)) return
    event.preventDefault()
    event.stopPropagation()
    const groupId = acceptGroup(event) ? readGroupDrag(event) : undefined
    const url = groupId ? undefined : readBookmarkDrag(event)
    clearHints()
    if (groupId) edit((current) => moveGroupOnBar(current, groupId, before))
    else if (url) edit((current) => moveToBar(current, url, before))
  }
  const dropOnGroup = (event: DragEvent, id: string) => {
    if (!accept(event)) return
    event.preventDefault()
    event.stopPropagation()
    const url = readBookmarkDrag(event)
    clearHints()
    if (url) edit((current) => moveToGroup(current, url, id))
  }

  const bookmarkMenu = (item: Item, group?: string) => (
    <ContextMenuContent data-browser-site-menu="" style={menuStyle} className="w-44 text-xs">
      <ContextMenuItem onSelect={() => onNavigate(item.url)}><ExternalLink className="mr-2 size-3.5" />打开链接</ContextMenuItem>
      {onOpenNewTab && <ContextMenuItem onSelect={() => { onOpenNewTab(item.url); setOpen(false) }}><SquarePlus className="mr-2 size-3.5" />在新标签页打开</ContextMenuItem>}
      <ContextMenuItem onSelect={() => void navigator.clipboard.writeText(item.url)}><Copy className="mr-2 size-3.5" />复制链接</ContextMenuItem>
      {group && editable && <ContextMenuItem onSelect={() => edit((current) => moveOutOfGroup(current, item.url, group))}><FolderMinus className="mr-2 size-3.5" />移出分组</ContextMenuItem>}
      {onRemove && <ContextMenuItem onSelect={() => onRemove(item.url)} className="text-red-600 focus:text-red-600"><Trash2 className="mr-2 size-3.5" />删除书签</ContextMenuItem>}
      {onReset && <><ContextMenuSeparator /><ContextMenuItem onSelect={onReset}><RotateCcw className="mr-2 size-3.5" />恢复初始书签</ContextMenuItem></>}
    </ContextMenuContent>
  )

  const bookmarkButton = (item: Item, token: string, hidden = false, group?: string) => {
    const btn = (
      <button
        key={token}
        data-title={`${item.title}\n${item.url}`}
        tabIndex={hidden ? -1 : undefined}
        draggable={editable && !hidden}
        onDragStart={(event) => startBookmarkDrag(event, item.url)}
        onDragEnd={clearHints}
        onDragOver={group || hidden ? undefined : (event) => { if (accept(event) || acceptGroup(event)) { event.preventDefault(); setDropBefore(token); setDropGroup(null) } }}
        onDrop={group || hidden ? undefined : (event) => dropOnBar(event, token)}
        onClick={() => { (onOpenNewTab ?? onNavigate)(item.url); setOpen(false); setOpenGroup(null) }}
        className={`browser-bookmark-button flex shrink-0 items-center gap-1.5 rounded px-1.5 py-1 text-xs transition-colors duration-150 hover:bg-stone-100 dark:hover:bg-white/10 ${group ? "w-full max-w-none" : "max-w-40"} ${dropBefore === token ? "shadow-[inset_2px_0_0_var(--browser-site-color,#16a34a)]" : ""}`}
      >
        {hidden ? <span className="size-3.5 shrink-0" /> : <BookmarkIcon url={item.url} favicon={item.favicon} discover={discoverIcons} onResolved={onIconResolved} />}
        <span className="truncate">{item.title}</span>
      </button>
    )
    if (hidden) return btn
    return <ContextMenu key={token}><ContextMenuTrigger asChild>{btn}</ContextMenuTrigger>{bookmarkMenu(item, group)}</ContextMenu>
  }

  const renderGroupContents = ({ group, members, children }: GroupEntry<Item>): ReactNode => <>
    {children.map((child) => <details key={child.token} className="group rounded-md" onDragOver={(event) => {
      if (!accept(event)) return
      event.preventDefault()
      event.stopPropagation()
    }} onDrop={(event) => dropOnGroup(event, child.group.id)}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 py-1 text-xs hover:bg-stone-100 dark:hover:bg-white/10 [&::-webkit-details-marker]:hidden">
        <ChevronRight size={12} className="shrink-0 text-stone-400 group-open:rotate-90" />
        <Folder size={14} className="shrink-0 text-amber-500" />
        <span className="min-w-0 flex-1 truncate" title={child.group.name}>{child.group.name}</span>
        <span className="text-[10px] text-stone-400">{child.count}</span>
      </summary>
      <div className="pl-2">{renderGroupContents(child)}</div>
    </details>)}
    {members.map((member) => bookmarkButton(member, bookmarkToken(member.url), false, group.id))}
    {!members.length && !children.length && <p className="px-2 py-4 text-center text-[11px] text-stone-400">把书签拖到这里</p>}
  </>

  const groupButton = (entry: GroupEntry<Item>, hidden = false) => {
    const { group, count, token } = entry
    const trigger = (
      <button
        type="button"
        data-title={`${group.name}（${count}）`}
        tabIndex={hidden ? -1 : undefined}
        draggable={editable && !hidden}
        onDragStart={(event) => startGroupDrag(event, group.id)}
        onDragEnd={clearHints}
        onDragOver={hidden ? undefined : (event) => {
          if (!accept(event) && !acceptGroup(event)) return
          event.preventDefault()
          if (accept(event)) {
            setDropGroup(group.id)
            clearTimeout(hoverTimer.current)
            // Hovering a dragged bookmark over a group opens it, so it can be dropped into the popup too.
            hoverTimer.current = setTimeout(() => setOpenGroup(group.id), 450)
          } else setDropBefore(token)
        }}
        onDragLeave={() => { setDropGroup(null); clearTimeout(hoverTimer.current) }}
        onDrop={hidden ? undefined : (event) => {
          const movedGroup = readGroupDrag(event)
          if (movedGroup && editable) { event.preventDefault(); clearHints(); edit((current) => moveGroupOnBar(current, movedGroup, token)); return }
          dropOnGroup(event, group.id)
        }}
        className={`browser-bookmark-button flex max-w-40 shrink-0 items-center gap-1.5 rounded px-1.5 py-1 text-xs transition-colors duration-150 hover:bg-stone-100 dark:hover:bg-white/10 ${dropGroup === group.id ? "bg-stone-200 ring-1 ring-[var(--browser-site-color,#16a34a)] dark:bg-white/15" : ""} ${dropBefore === token ? "shadow-[inset_2px_0_0_var(--browser-site-color,#16a34a)]" : ""}`}
      >
        <Folder size={14} className="shrink-0 text-amber-500" />
        <span className="truncate">{group.name}</span>
        <span className="text-[10px] text-stone-400">{count}</span>
      </button>
    )
    if (hidden) return <span key={token}>{trigger}</span>
    return (
      <Popover key={token} open={openGroup === group.id} onOpenChange={(value) => setOpenGroup(value ? group.id : null)}>
        <ContextMenu>
          <ContextMenuTrigger asChild><PopoverTrigger asChild>{trigger}</PopoverTrigger></ContextMenuTrigger>
          <ContextMenuContent data-browser-site-menu="" style={menuStyle} className="w-40 text-xs">
            {editable && <ContextMenuItem onSelect={() => setNaming({ parentId: group.id })}><FolderPlus className="mr-2 size-3.5" />新建子分组</ContextMenuItem>}
            {editable && <ContextMenuItem onSelect={() => setNaming({ id: group.id, initial: group.name })}><Pencil className="mr-2 size-3.5" />重命名分组</ContextMenuItem>}
            {editable && <ContextMenuItem onSelect={() => edit((current) => deleteGroup(current, group.id))} className="text-red-600 focus:text-red-600"><Trash2 className="mr-2 size-3.5" />删除分组</ContextMenuItem>}
          </ContextMenuContent>
        </ContextMenu>
        <PopoverContent align="start" className="z-[250] w-60 p-1.5" onOpenAutoFocus={(event) => event.preventDefault()}
          onDragOver={(event) => { if (accept(event)) event.preventDefault() }} onDrop={(event) => dropOnGroup(event, group.id)}>
          <div className="px-1.5 pb-1 pt-0.5 text-[11px] font-semibold text-stone-400">{group.name}</div>
          {renderGroupContents(entry)}
        </PopoverContent>
      </Popover>
    )
  }

  const renderEntry = (entry: (typeof entries)[number], hidden = false) => entry.kind === "group" ? groupButton(entry, hidden) : bookmarkButton(entry.item, entry.token, hidden)

  return (
    <BrowserSiteColorContext.Provider value={effectiveSiteColor(siteColor)}>
    <div
      ref={container}
      className="browser-bookmarks relative min-w-0 overflow-hidden"
      onDragOver={(event) => { if (accept(event) || acceptGroup(event)) { event.preventDefault(); setDropBefore(null) } }}
      onDrop={(event) => dropOnBar(event)}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) clearHints() }}
    >
      <div ref={measure} aria-hidden className="pointer-events-none invisible absolute flex gap-2 whitespace-nowrap">{entries.map((entry) => renderEntry(entry, true))}</div>
      {entries.slice(0, count).map((entry) => renderEntry(entry))}
      <button type="button" className="ml-auto grid size-6 shrink-0 place-items-center rounded text-stone-500 hover:!bg-stone-100 hover:!text-stone-700 dark:text-stone-300 dark:hover:!bg-white/10" aria-label="全部书签" data-title="全部书签" onClick={() => setOpen(true)}>
        <ChevronsRight size={16} />
      </button>
      {editable && <button type="button" className="grid size-6 shrink-0 place-items-center rounded text-stone-400 hover:!bg-stone-100 hover:!text-stone-700 dark:hover:!bg-white/10" aria-label="新建书签分组" data-title="新建分组" onClick={() => setNaming({})}><FolderPlus size={14} /></button>}
      <BookmarksSheet open={open} onOpenChange={setOpen} items={items} layout={layout} onLayoutChange={onLayoutChange} onNavigate={onNavigate} onOpenNewTab={onOpenNewTab} onRemove={onRemove} onImport={onImport} discoverIcons={discoverIcons} onIconResolved={onIconResolved} />
      {naming && <GroupNameDialog title={naming.id ? "重命名分组" : naming.parentId ? "新建子分组" : "新建分组"} initial={naming.initial} confirmText={naming.id ? "保存" : "创建"} onClose={() => setNaming(null)} onSubmit={(name) => edit((current) => naming.id ? renameGroup(current, naming.id, name) : naming.parentId ? createSubgroup(current, naming.parentId, name) : createGroup(current, name))} />}
    </div>
    </BrowserSiteColorContext.Provider>
  )
}
