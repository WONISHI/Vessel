import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react"
import { attachResourceBrowser, beginBrowserDrag, finishBrowserDrag, getResourceBrowser } from "./state"

/** Menu rows need pointer dragging; native drag initiation competes with menu selection. */
export function useMenuBrowserDrag() {
  const stop = useRef<(() => void) | undefined>(undefined)
  const dragged = useRef(false)
  useEffect(() => () => stop.current?.(), [])
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return
      stop.current?.()
      dragged.current = false
      // Own this gesture instead of relying on Chromium's native menu-row drag.
      event.preventDefault()
      const { clientX: x, clientY: y, pointerId } = event
      const source = event.currentTarget
      source.setPointerCapture?.(pointerId)
      const cleanup = () => {
        window.removeEventListener("pointermove", move, true)
        window.removeEventListener("pointerup", up, true)
        window.removeEventListener("pointercancel", cancel, true)
        window.removeEventListener("keydown", key, true)
        window.removeEventListener("blur", cancel)
        if (source.hasPointerCapture?.(pointerId)) source.releasePointerCapture(pointerId)
        if (dragged.current) finishBrowserDrag()
        stop.current = undefined
      }
      const move = (next: globalThis.PointerEvent) => {
        if (next.pointerId !== pointerId) return
        if (!dragged.current && Math.hypot(next.clientX - x, next.clientY - y) >= 6) dragged.current = beginBrowserDrag({ x: next.clientX, y: next.clientY })
        if (dragged.current) next.preventDefault()
      }
      const up = (next: globalThis.PointerEvent) => {
        if (next.pointerId !== pointerId) return
        const bounds = getResourceBrowser().bounds
        const drop = dragged.current && bounds && next.clientX >= bounds.left && next.clientX < bounds.left + bounds.width && next.clientY >= bounds.top && next.clientY < bounds.top + bounds.height
        cleanup()
        if (drop) attachResourceBrowser()
      }
      const cancel = () => cleanup()
      const key = (next: KeyboardEvent) => { if (next.key === "Escape") cleanup() }
      stop.current = cleanup
      window.addEventListener("pointermove", move, true)
      window.addEventListener("pointerup", up, true)
      window.addEventListener("pointercancel", cancel, true)
      window.addEventListener("keydown", key, true)
      window.addEventListener("blur", cancel)
    },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (dragged.current) { event.preventDefault(); event.stopPropagation() }
    },
    onKeyDownCapture() { dragged.current = false }
  }
}
