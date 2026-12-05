import { useLayoutEffect, useRef } from "react"

/** Include custom messages in the SVG bounds without scaling down the graph. */
export function useFitHistoryDiagram(enabled = true) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = root.current
    if (!element || !enabled) return
    let frame = 0
    let disposed = false
    const fit = () => {
      frame = 0
      const svg = element.querySelector("svg")
      if (!svg || typeof svg.getBBox !== "function") return
      const box = svg.getBBox()
      if (!(box.width > 0 && box.height > 0)) return
      const padding = 16
      const viewBox = `${box.x - padding} ${box.y - padding} ${box.width + padding * 2} ${box.height + padding * 2}`
      if (svg.getAttribute("viewBox") !== viewBox) svg.setAttribute("viewBox", viewBox)
      const width = box.width + padding * 2
      const height = box.height + padding * 2
      svg.style.width = `${width}px`
      svg.style.height = `${height}px`
      svg.setAttribute("preserveAspectRatio", "xMinYMin meet")
    }
    const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(fit) }
    const mutations = new MutationObserver(schedule)
    mutations.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ["width", "height", "transform", "d"] })
    const resize = new ResizeObserver(schedule)
    resize.observe(element)
    schedule()
    void document.fonts?.ready.then(schedule)
    return () => { disposed = true; mutations.disconnect(); resize.disconnect(); cancelAnimationFrame(frame) }
  }, [enabled])
  return root
}
