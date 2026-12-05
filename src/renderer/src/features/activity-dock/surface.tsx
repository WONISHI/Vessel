/* eslint-disable react-hooks/immutability -- The stable state value is a native DOM portal target. Layout effects update its viewport, not React render state. */
import { useLayoutEffect, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ActivitySurfaceContext } from "./context"
import { focusActivity, useActivityFocus, type ActivityId } from "./state"

/** Keep cached native webviews in one DOM parent as their main page is hidden. */
export function ActivitySurface({ id, visible, viewport, layerMotion, onLayerMotionEnd, children }: { id: ActivityId; visible: boolean; viewport?: HTMLElement | null; layerMotion?: "incoming" | "outgoing"; onLayerMotionEnd?: () => void; children: ReactNode }) {
  const focused = useActivityFocus()
  const [home, setHome] = useState<HTMLDivElement | null>(null)
  const [container] = useState(() => { const node = document.createElement("div"); node.className = "activity-surface-content"; node.dataset.activitySurface = id; return node })
  useLayoutEffect(() => {
    const target = viewport ?? home
    const sync = () => {
      container.setAttribute("data-activity-focused", String(focused === id))
      container.id = `activity-body-${id}`
      if (!visible || !target) { container.style.display = "none"; return }
      const rect = target.getBoundingClientRect()
      Object.assign(container.style, { display: "flex", position: "fixed", left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, zIndex: viewport ? "2" : "0", paddingRight: "0", boxSizing: "border-box" })
    }
    if (!container.isConnected) document.body.appendChild(container)
    sync()
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : undefined
    if (target) observer?.observe(target)
    window.addEventListener("resize", sync)
    return () => { observer?.disconnect(); window.removeEventListener("resize", sync) }
  }, [container, focused, home, id, visible, viewport])
  useLayoutEffect(() => () => { container.remove() }, [container])
  useLayoutEffect(() => { if (visible && !layerMotion) focusActivity(id) }, [visible, id, layerMotion])
  return <>
    <div ref={setHome} hidden={!visible || Boolean(viewport)} data-activity-home={id} className="activity-surface-home" onPointerDownCapture={() => focusActivity(id)} onFocusCapture={() => focusActivity(id)} />
    {createPortal(<ActivitySurfaceContext.Provider value={id}><div className="activity-surface-body" data-resource-layer-motion={layerMotion} inert={Boolean(layerMotion)} aria-hidden={Boolean(layerMotion)}
      onAnimationEnd={event => { if (event.target === event.currentTarget) onLayerMotionEnd?.() }}
      onPointerDownCapture={() => { if (!layerMotion) focusActivity(id) }} onFocusCapture={() => { if (!layerMotion) focusActivity(id) }}>{children}</div></ActivitySurfaceContext.Provider>, container)}
  </>
}
