import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Fragment } from "react"
import { BrowserFavicon } from "@/components/browser-favicon"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { Globe, Plus, X } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
type PreviewTab = { frozen?: boolean; id: string; title: string; active?: boolean; url?: string; favicon?: string; icon?: ReactNode }

/** Renders the tab switcher component. */
export function TabSwitcher({
  children,
  tabs,
  onSelect,
  side = "bottom",
  preview = false,
  onNew,
  onClose,
  triggerClassName,
  contentClassName,
  titleSide,
  disabled = false,
  contextActions
}: {
  children: ReactNode
  tabs: PreviewTab[]
  onSelect: (id: string) => void
  side?: "bottom" | "right"
  preview?: boolean
  onNew?: () => void
  onClose?: (id: string) => void
  triggerClassName?: string
  contentClassName?: string
  titleSide?: "left" | "right"
  disabled?: boolean
  contextActions?: (tab: PreviewTab) => { label: string; icon: ReactNode; onSelect: () => void; disabled?: boolean; separatorBefore?: boolean }[]
}) {
  const [open, setOpen] = useState(false)
  if (disabled && open) setOpen(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pointerOpened = useRef(false)
  const contextMenuFocus = useRef(false)
  const rowContextOpen = useRef(false)

  /** Performs the enter operation. */
  const enter = () => {
    clearTimeout(timer.current)
    if (!disabled) setOpen(tabs.length > 0)
  }

  /** Performs the leave operation. */
  const leave = () => {
    clearTimeout(timer.current)
    if (rowContextOpen.current) return
    timer.current = setTimeout(() => setOpen(false), 180)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!tabs.length) return <>{children}</>
  return (
    <DropdownMenu
      modal={false}
      open={open && !disabled}
      onOpenChange={(value) => { if (!disabled && !rowContextOpen.current) setOpen(value) }}
    >
      <DropdownMenuTrigger asChild>
        <span
          data-state={open ? "open" : "closed"}
          className={cn("inline-flex shrink-0", triggerClassName)}
          onMouseEnter={(event) => {
            if (!event.currentTarget.contains(event.target as Node)) return
            contextMenuFocus.current = false
            pointerOpened.current = true
            enter()
          }}
          onMouseLeave={leave}
          onPointerEnter={(event) => {
            if (event.pointerType === "touch" || !event.currentTarget.contains(event.target as Node)) return
            contextMenuFocus.current = false
            pointerOpened.current = true
            enter()
          }}
          onPointerMove={(event) => {
            // Native guest views and click-to-dismiss menus can leave the pointer
            // inside this trigger without delivering another mouseenter.
            if (event.pointerType === "touch" || event.buttons || contextMenuFocus.current || rowContextOpen.current || !event.currentTarget.contains(event.target as Node)) return
            pointerOpened.current = true
            enter()
          }}
          onFocus={(event) => {
            if (!contextMenuFocus.current && event.currentTarget.contains(event.target as Node)) { pointerOpened.current = false; enter() }
          }}
          onContextMenuCapture={() => {
            contextMenuFocus.current = true
            clearTimeout(timer.current)
            setOpen(false)
          }}
        >
          {children}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align="start"
        onOpenAutoFocus={(event) => { if (pointerOpened.current) event.preventDefault() }}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(event) => { if (rowContextOpen.current) event.preventDefault() }}
        onMouseEnter={enter}
        onMouseLeave={leave}
        className={cn(preview ? "z-[70] w-[280px] overflow-hidden rounded-xl border-stone-200 bg-white p-0 shadow-xl" : "z-[70] w-64 p-1", contentClassName)}
      >
        {preview ? (
          <div className="flex items-center gap-2 border-b border-stone-100 bg-[#faf9f7] px-3 py-2.5">
            <span className="flex size-6 items-center justify-center rounded-md bg-emerald-50 text-green-600">
              <Globe size={13} />
            </span>
            <span className="text-xs font-semibold">已打开标签页</span>
            <span className="rounded-full bg-green-600 px-1.5 text-[10px] font-semibold text-white">{tabs.length}</span>
            <button
              aria-label="新建浏览器标签页"
              className="ml-auto flex size-6 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200"
              onClick={() => {
                onNew?.()
                setOpen(false)
              }}
            >
              <Plus size={14} />
            </button>
          </div>
        ) : (
          <div className="px-2 py-2 text-xs text-stone-400">已打开 {tabs.length} 个标签页</div>
        )}
        <ScrollArea className={`[&_[data-radix-scroll-area-viewport]>div]:!block max-h-[min(18rem,60vh)] [&_[data-radix-scroll-area-viewport]]:max-h-[min(18rem,60vh)] ${preview ? "p-1" : ""}`}>
          {tabs.map((tab) => {
            const row = <div
              key={tab.id}
              className="group relative"
            >
              <DropdownMenuItem
                data-dark-list-item
                data-active={tab.active}
                onSelect={() => {
                  onSelect(tab.id)
                  setOpen(false)
                }}
                className={`relative flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs focus:!bg-[#f0efed] focus:!text-stone-700 data-[highlighted]:!bg-[#f0efed] data-[highlighted]:!text-stone-700 ${tab.active ? `bg-[#f0efed] text-stone-700` : "text-stone-700"} ${preview ? "gap-3 pr-8" : ""} ${tab.frozen ? "!gap-3.5" : ""} ${onClose ? "pr-9" : ""}`}
                data-title={tab.title}
                data-title-side={titleSide}
              >
                {preview && tab.active && <span className="absolute left-0 top-3 bottom-3 w-[3px] rounded-r bg-green-600" />}
                <span className="flex size-4 shrink-0 items-center justify-center">
                  {tab.icon ?? <BrowserFavicon key={`${tab.url}:${tab.favicon || ""}`} url={tab.url} favicon={tab.favicon} frozen={tab.frozen} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`dark-list-title block truncate ${preview ? "font-semibold" : ""}`}>{tab.title}</span>
                  {preview && <span className="dark-list-description mt-0.5 block truncate text-[11px] font-normal tracking-wide text-stone-400">{tab.url?.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>}
                </span>
              </DropdownMenuItem>
              {onClose && (
                <button
                  type="button"
                  aria-label={`关闭 ${tab.title}`}
                  data-title="关闭标签页"
                  data-title-side={titleSide}
                  onClick={(e) => {
                    e.stopPropagation()
                    onClose(tab.id)
                  }}
                  className="absolute right-2 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-stone-400 opacity-0 hover:bg-stone-200 hover:text-stone-700 focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            if (!contextActions) return row
            return <ContextMenu key={tab.id} onOpenChange={(value) => {
              rowContextOpen.current = value
              clearTimeout(timer.current)
              if (!value) setOpen(false)
            }}>
              <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
              <ContextMenuContent className="z-[520] w-44" onCloseAutoFocus={(event) => event.preventDefault()}>
                {contextActions(tab).map((action) => <Fragment key={action.label}>
                  {action.separatorBefore && <ContextMenuSeparator />}
                  <ContextMenuItem disabled={action.disabled} onSelect={() => {
                    rowContextOpen.current = false
                    action.onSelect()
                    setOpen(false)
                  }}>{action.icon}{action.label}</ContextMenuItem>
                </Fragment>)}
              </ContextMenuContent>
            </ContextMenu>
          })}
        </ScrollArea>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
