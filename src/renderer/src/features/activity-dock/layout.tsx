import { useCallback, useEffect, useMemo, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { ACTIVITY_ITEMS } from "@/components/layout/activity-bar/constants"
import { GripVertical, Maximize2, Settings, X } from "lucide-react"
import { ACTIVITY_DRAG_TYPE } from "./drag"
import { ActivityDraggable } from "./draggable"
import { DockTargets } from "./context"
import { activityFromPath, activityLocation, closeActivityDock, dockActivity, dockLayout, dockSideAt, dragActivity, focusActivity, getActivityDockState, resizeActivityDock, setMainActivity, useActivityDocks, type ActivityDock, type ActivityId, type DockSide } from "./state"
import "./style.css"
import { createPortal } from "react-dom"

const labels = { left: "左侧", right: "右侧", top: "顶部", bottom: "底部", floating: "悬浮" }
function DockFrame({ panel, rect, target }: { panel: ActivityDock; rect: { left: number; top: number; width: number; height: number }; target: (node: HTMLDivElement | null) => void }) {
  const { focused } = useActivityDocks()
  const navigate = useNavigate()
  const item = panel.id === "settings" ? { label: "设置", icon: Settings } : ACTIVITY_ITEMS.find(item => item.id === panel.id)!
  const Icon = item.icon
  const adjustsHeight = panel.side === "top" || panel.side === "bottom"
  const resizeCursor = panel.side === "floating" ? "nwse-resize" : adjustsHeight ? "row-resize" : "col-resize"
  const [resizing, setResizing] = useState(false)
  const resize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setResizing(true)
    const x = event.clientX, y = event.clientY
    const handle = event.currentTarget
    const move = (next: globalThis.PointerEvent) => {
      const horizontal = panel.side === "left" || panel.side === "right" || panel.side === "floating"
      resizeActivityDock(panel.id, horizontal
        ? { width: Math.max(280, rect.width + (next.clientX - x) * (panel.side === "right" ? -1 : 1)), ...(panel.side === "floating" ? { height: Math.max(180, rect.height + next.clientY - y) } : {}) }
        : { height: Math.max(180, rect.height + (next.clientY - y) * (panel.side === "bottom" ? -1 : 1)) })
    }
    const end = () => { setResizing(false); handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", end); handle.removeEventListener("pointercancel", end); handle.removeEventListener("lostpointercapture", end) }
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", end)
    handle.addEventListener("pointercancel", end)
    handle.addEventListener("lostpointercapture", end)
  }
  return <Sheet open modal={false} onOpenChange={open => { if (!open) closeActivityDock(panel.id) }}>
    <SheetContent side={panel.side === "floating" ? "right" : panel.side} showOverlay={false} showCloseButton={false}
      data-activity-dock={panel.id} data-side={panel.side} data-focused={focused === panel.id} tabIndex={-1}
      aria-owns={`activity-body-${panel.id}`}
      style={{ ...rect, right: "auto", bottom: "auto", zIndex: focused === panel.id ? 32 : 30 } as CSSProperties}
      className="activity-dock-frame" onPointerDownCapture={() => focusActivity(panel.id)} onFocusCapture={() => focusActivity(panel.id)}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
      onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => event.preventDefault()}>
      <header className="activity-dock-titlebar">
        <ActivityDraggable id={panel.id}><div className="activity-dock-drag" data-title="拖动面板，靠近页面边缘停靠"><GripVertical size={13} /><Icon size={14} /><SheetTitle className="text-xs font-medium">{item.label}</SheetTitle></div></ActivityDraggable>
        <button aria-label={`${item.label}返回主页面`} data-title="返回主页面" onClick={() => { const path = activityLocation(panel.id); closeActivityDock(panel.id); void navigate(path) }}><Maximize2 size={13} /></button>
        <button aria-label={`关闭${item.label}面板`} data-title="关闭面板" onClick={() => closeActivityDock(panel.id)}><X size={14} /></button>
      </header>
      <SheetDescription className="sr-only">{item.label}面板，拖动标题栏调整位置，点击后使用此面板的快捷键。</SheetDescription>
      <div ref={target} className="activity-dock-target" />
      <div role="separator" tabIndex={0} aria-label={`调整${item.label}面板大小`}
        aria-orientation={panel.side === "floating" ? undefined : adjustsHeight ? "horizontal" : "vertical"}
        aria-valuemin={adjustsHeight ? 180 : 280} aria-valuenow={Math.round(adjustsHeight ? rect.height : rect.width)}
        data-title={adjustsHeight ? "上下拖动调整高度" : panel.side === "floating" ? "拖动调整宽度和高度" : "左右拖动调整宽度"}
        className="activity-dock-resize" onPointerDown={resize} onKeyDown={event => {
          const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight"
          const vertical = event.key === "ArrowUp" || event.key === "ArrowDown"
          if (!(panel.side === "floating" ? horizontal || vertical : adjustsHeight ? vertical : horizontal)) return
          event.preventDefault(); event.stopPropagation()
          const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1
          const step = (event.shiftKey ? 50 : 10) * direction * (panel.side === "right" || panel.side === "bottom" ? -1 : 1)
          resizeActivityDock(panel.id, adjustsHeight || (panel.side === "floating" && vertical)
            ? { height: Math.max(180, rect.height + step) } : { width: Math.max(280, rect.width + step) })
        }} />
      {resizing && createPortal(<div className="activity-dock-resize-cover" style={{ cursor: resizeCursor }} />, document.body)}
    </SheetContent>
  </Sheet>
}

/** Shared docking host. Main content is inset; floating sheets remain above it. */
export function ActivityDockLayout({ children }: { children: ReactNode }) {
  const { docks: savedDocks, dragging } = useActivityDocks()
  const location = useLocation()
  const enabled = !location.pathname.startsWith("/login")
  const docks = enabled ? savedDocks : []
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const [targets, setTargets] = useState<Partial<Record<ActivityId, HTMLElement>>>({})
  const [preview, setPreview] = useState<DockSide>("floating")
  useEffect(() => { const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight }); window.addEventListener("resize", resize); return () => window.removeEventListener("resize", resize) }, [])
  useEffect(() => { setMainActivity(activityFromPath(location.pathname)) }, [location.pathname])
  useEffect(() => {
    if (!dragging) return
    const cancel = (event: KeyboardEvent) => { if (event.key === "Escape") dragActivity(undefined) }
    window.addEventListener("keydown", cancel, true)
    return () => window.removeEventListener("keydown", cancel, true)
  }, [dragging])
  const bindTarget = useCallback((id: ActivityId, node: HTMLDivElement | null) => setTargets(previous => {
    if (previous[id] === (node ?? undefined)) return previous
    const next = { ...previous }
    if (node) next[id] = node
    else delete next[id]
    return next
  }), [])
  const ids = savedDocks.map(panel => panel.id).join(",")
  const callbacks = useMemo(() => Object.fromEntries(ids.split(",").filter(Boolean).map(id => [id, (node: HTMLDivElement | null) => bindTarget(id as ActivityId, node)])), [ids, bindTarget])
  const layout = dockLayout(docks, viewport.width, viewport.height)
  return <DockTargets.Provider value={targets}>
    <div className="activity-main-area" style={{ paddingLeft: layout.insets.left, paddingRight: layout.insets.right, paddingTop: layout.insets.top, paddingBottom: layout.insets.bottom }}
      onPointerDownCapture={() => { if (!activityFromPath(location.pathname)) focusActivity(undefined) }}
      onFocusCapture={() => { if (!activityFromPath(location.pathname)) focusActivity(undefined) }}>{children}</div>
    {docks.map(panel => <DockFrame key={panel.id} panel={panel} rect={layout.rect(panel)} target={callbacks[panel.id]} />)}
    {enabled && dragging && <div className="activity-drop-surface" onDragOver={event => {
      if (!event.dataTransfer.types.includes(ACTIVITY_DRAG_TYPE)) return
      event.preventDefault(); event.dataTransfer.dropEffect = "move"
      setPreview(dockSideAt(event.clientX, event.clientY, viewport.width, viewport.height))
    }} onDrop={event => {
      const id = getActivityDockState().dragging
      if (!id || event.dataTransfer.getData(ACTIVITY_DRAG_TYPE) !== id) return
      event.preventDefault(); event.stopPropagation()
      dockActivity(id, dockSideAt(event.clientX, event.clientY, viewport.width, viewport.height), { x: event.clientX - 80, y: event.clientY - 16 })
    }}>
      {(["left", "right", "top", "bottom", "floating"] as const).map(side => <div key={side} data-drop-side={side} data-active={preview === side} className="activity-drop-zone">{side === "floating" ? "松开以悬浮打开" : `松开以停靠到${labels[side]}`}</div>)}
    </div>}
  </DockTargets.Provider>
}
