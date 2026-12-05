import { Globe, Plus } from "lucide-react"
import { useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import type { ContentBounds } from "./state"

/** Move only the drag card each frame, without rerendering the live browser/editor. */
export function BrowserDragPreview({ point, bounds }: { point: { x: number; y: number }; bounds: ContentBounds }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    let frame = 0
    let cursor = point
    const paint = () => {
      frame = 0
      const x = Math.max(8, Math.min(cursor.x + 14, window.innerWidth - 184))
      const y = Math.max(8, Math.min(cursor.y + 14, window.innerHeight - 64))
      element.style.transform = `translate3d(${x}px, ${y}px, 0)`
      element.dataset.canDrop = String(cursor.x >= bounds.left && cursor.x < bounds.left + bounds.width && cursor.y >= bounds.top && cursor.y < bounds.top + bounds.height)
    }
    const move = (event: PointerEvent) => {
      cursor = { x: event.clientX, y: event.clientY }
      if (!frame) frame = requestAnimationFrame(paint)
    }
    paint()
    document.documentElement.classList.add("resource-browser-pointer-dragging")
    window.addEventListener("pointermove", move, true)
    return () => {
      window.removeEventListener("pointermove", move, true)
      cancelAnimationFrame(frame)
      document.documentElement.classList.remove("resource-browser-pointer-dragging")
    }
  }, [point, bounds])
  return createPortal(<div ref={root} className="resource-browser-drag-preview" aria-hidden="true">
    <Globe className="resource-browser-drag-icon" />
    <div><strong>浏览器</strong><small className="resource-browser-drag-ready">松开叠放到内容区</small><small className="resource-browser-drag-outside">拖到项目内容区</small></div>
    <Plus className="resource-browser-drag-add" />
  </div>, document.body)
}
