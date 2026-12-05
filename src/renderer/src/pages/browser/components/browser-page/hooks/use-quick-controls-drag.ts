import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react"
import type { ContentBounds } from "@/features/resource-browser/state"

/** Long-press the grip to move the whole palette, including an expanded tab list. */
export function useQuickControlsDrag(bounds?: ContentBounds | null) {
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const cleanup = useRef<(() => void) | null>(null)
  const constrain = useCallback((left: number, top: number) => {
    const rect = panel?.getBoundingClientRect()
    return {
      left: Math.max((bounds?.left ?? 0) + 8, Math.min(left, (bounds ? bounds.left + bounds.width : innerWidth) - (rect?.width ?? 0) - 8)),
      top: Math.max((bounds?.top ?? 0) + 8, Math.min(top, (bounds ? bounds.top + bounds.height : innerHeight) - (rect?.height ?? 0) - 8))
    }
  }, [panel, bounds])

  useEffect(() => {
    const clamp = () => setPosition(current => {
      if (!current) return current
      const next = constrain(current.left, current.top)
      return next.left === current.left && next.top === current.top ? current : next
    })
    const resize = () => { cleanup.current?.(); clamp() }
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(clamp)
    if (panel) observer?.observe(panel)
    window.addEventListener("resize", resize)
    return () => {
      cleanup.current?.()
      observer?.disconnect()
      window.removeEventListener("resize", resize)
    }
  }, [constrain, panel])

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !panel || cleanup.current) return
    event.preventDefault()
    const handle = event.currentTarget
    const id = event.pointerId
    const start = { x: event.clientX, y: event.clientY }
    const rect = panel.getBoundingClientRect()
    let active = false
    const timer = setTimeout(() => {
      active = true
      setDragging(true)
      document.body.classList.add("browser-quick-controls-dragging")
    }, 350)
    const stop = (input?: globalThis.PointerEvent | Event) => {
      if (input && "pointerId" in input && input.pointerId !== id) return
      clearTimeout(timer)
      document.body.classList.remove("browser-quick-controls-dragging")
      setDragging(false)
      cleanup.current = null
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", stop)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("blur", stop)
      handle.removeEventListener("lostpointercapture", stop)
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
    }
    const move = (input: globalThis.PointerEvent) => {
      if (input.pointerId !== id) return
      if (!active) {
        // Moving before the hold completes is not an intentional drag.
        if (Math.hypot(input.clientX - start.x, input.clientY - start.y) > 5) stop()
        return
      }
      input.preventDefault()
      setPosition(constrain(rect.left + input.clientX - start.x, rect.top + input.clientY - start.y))
    }
    cleanup.current = stop
    handle.setPointerCapture(id)
    handle.addEventListener("lostpointercapture", stop)
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", stop)
    window.addEventListener("pointercancel", stop)
    window.addEventListener("blur", stop)
  }

  return { panelRef: setPanel, dragging, onPointerDown, style: position ? { ...position, transform: "none" } : undefined }
}
