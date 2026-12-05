import { useLayoutEffect, useState, type RefObject } from "react"

/** Keep metadata DOM bounded while retaining the SVG's continuous branch connections. */
export function useHistoryRowWindow(root: RefObject<HTMLDivElement | null>) {
  const [range, setRange] = useState<{ start: number; end: number } | null>(null)
  useLayoutEffect(() => {
    const viewport = root.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]")
    if (!viewport) return
    let frame = 0
    const measure = () => {
      frame = 0
      if (!viewport.clientHeight) return
      const start = Math.max(0, Math.floor((viewport.scrollTop - 40) / 36) - 10)
      const end = Math.ceil((viewport.scrollTop + viewport.clientHeight) / 36) + 10
      setRange(previous => previous?.start === start && previous.end === end ? previous : { start, end })
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const resize = new ResizeObserver(schedule)
    resize.observe(viewport)
    viewport.addEventListener("scroll", schedule, { passive: true })
    schedule()
    return () => { cancelAnimationFrame(frame); resize.disconnect(); viewport.removeEventListener("scroll", schedule) }
  }, [root])
  return range
}
