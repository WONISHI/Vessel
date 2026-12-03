/* eslint-disable react-hooks/immutability -- The stable state value is a native DOM portal target. Layout effects update its viewport, not React render state. */
import { useContext, useLayoutEffect, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ActivitySurfaceContext, DockTargets } from "./context"
import { focusActivity, useActivityDocks, type ActivityId } from "./state"

/** Keep native webviews in one DOM parent; only their viewport follows the sheet. */
export function ActivitySurface({ id, visible, children }: { id: ActivityId; visible: boolean; children: ReactNode }) {
  const { docks, focused } = useActivityDocks()
  const docked = docks.some(dock => dock.id === id)
  const targets = useContext(DockTargets)
  const [home, setHome] = useState<HTMLDivElement | null>(null)
  const [container] = useState(() => { const node = document.createElement("div"); node.className = "activity-surface-content"; node.dataset.activitySurface = id; return node })
  useLayoutEffect(() => {
    const target = docked ? targets[id] : home
    const sync = () => {
      container.setAttribute("data-activity-focused", String(focused === id))
      container.id = `activity-body-${id}`
      if ((!visible && !docked) || !target) { container.style.display = "none"; return }
      const rect = target.getBoundingClientRect()
      Object.assign(container.style, { display: "flex", position: "fixed", left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, zIndex: docked ? focused === id ? "31" : "29" : "0" })
    }
    if (!container.isConnected) document.body.appendChild(container)
    sync()
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : undefined
    if (target) observer?.observe(target)
    window.addEventListener("resize", sync)
    return () => { observer?.disconnect(); window.removeEventListener("resize", sync) }
  }, [container, docked, docks, focused, home, id, targets, visible])
  useLayoutEffect(() => () => { container.remove() }, [container])
  useLayoutEffect(() => { if (visible && !docked) focusActivity(id) }, [visible, docked, id])
  return <>
    <div ref={setHome} hidden={!visible || docked} data-activity-home={id} className="activity-surface-home" onPointerDownCapture={() => focusActivity(id)} onFocusCapture={() => focusActivity(id)} />
    {createPortal(<ActivitySurfaceContext.Provider value={id}><div className="activity-surface-body" data-docked={docked || undefined} onPointerDownCapture={() => focusActivity(id)} onFocusCapture={() => focusActivity(id)}>{children}</div></ActivitySurfaceContext.Provider>, container)}
  </>
}
