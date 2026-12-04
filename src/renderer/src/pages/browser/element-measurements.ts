/** Serialized into the inspected page: keep every runtime dependency inside this function.
 * Distances use rendered border boxes, not CSS margin sums (margins may collapse or use gap).
 * The nearest visible sibling in each direction is measured, falling back to the parent's
 * inner border edge. Work is bounded and coalesced to one paint; no page layout is modified.
 */
export function createElementMeasurements(root: ShadowRoot, offset: (doc: Document) => { x: number; y: number }) {
  const layer = document.createElement("div")
  layer.className = "element-measurements"
  layer.setAttribute("aria-hidden", "true")
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:1;overflow:hidden"
  root.append(layer)
  let target: Element | undefined, frame = 0, disposed = false
  const number = (value: string) => Number.parseFloat(value) || 0
  const format = (value: number) => String(Math.round(value * 10) / 10)
  const add = (parent: DocumentFragment, kind: string, left: number, top: number, width: number, height: number, color: string) => {
    const node = document.createElement("div")
    node.dataset.measure = kind
    node.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${Math.max(0, width)}px;height:${Math.max(0, height)}px;background:${color};pointer-events:none`
    parent.append(node)
    return node
  }
  const badge = (parent: DocumentFragment, kind: string, text: string, x: number, y: number, color: string) => {
    const node = add(parent, kind, Math.max(4, Math.min(x, innerWidth - text.length * 7 - 16)), Math.max(4, Math.min(y, innerHeight - 24)), 0, 20, color)
    node.style.width = "max-content"
    node.style.padding = "1px 6px"
    node.style.borderRadius = "4px"
    node.style.color = "white"
    node.style.font = "600 11px/18px ui-monospace,Menlo,monospace"
    node.textContent = text
    return node
  }
  const render = () => {
    frame = 0
    if (disposed || !target?.isConnected) { layer.replaceChildren(); return }
    const element = target
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) { layer.replaceChildren(); return }
    const origin = offset(element.ownerDocument)
    const style = element.ownerDocument.defaultView!.getComputedStyle(element)
    const left = rect.left + origin.x, top = rect.top + origin.y
    const right = left + rect.width, bottom = top + rect.height
    const nodes = document.createDocumentFragment()
    const size = badge(nodes, "size", `${format(rect.width)} × ${format(rect.height)} · px`, left + rect.width / 2, bottom + 5, "#7860ee")
    if (bottom + 27 > innerHeight) size.style.top = `${Math.max(4, top - 25)}px`
    for (const [x, y] of [[left, top], [right, top], [left, bottom], [right, bottom]]) {
      const dot = add(nodes, "corner", x - 2, y - 2, 4, 4, "white")
      dot.style.border = "1px solid #7860ee"
      dot.style.borderRadius = "50%"
    }
    // Computed padding/margins are layout lengths. Scale them for transformed HTML boxes.
    const sx = rect.width / ((element as HTMLElement).offsetWidth || rect.width)
    const sy = rect.height / ((element as HTMLElement).offsetHeight || rect.height)
    const bt = number(style.borderTopWidth) * sy, bb = number(style.borderBottomWidth) * sy
    const bl = number(style.borderLeftWidth) * sx, br = number(style.borderRightWidth) * sx
    const pt = Math.min(number(style.paddingTop) * sy, rect.height - bt - bb)
    const pb = Math.min(number(style.paddingBottom) * sy, rect.height - bt - bb)
    const pl = Math.min(number(style.paddingLeft) * sx, rect.width - bl - br)
    const pr = Math.min(number(style.paddingRight) * sx, rect.width - bl - br)
    for (const [kind, x, y, w, h] of [
      ["padding-top", left + bl, top + bt, rect.width - bl - br, pt],
      ["padding-bottom", left + bl, bottom - bb - pb, rect.width - bl - br, pb],
      ["padding-left", left + bl, top + bt + pt, pl, rect.height - bt - bb - pt - pb],
      ["padding-right", right - br - pr, top + bt + pt, pr, rect.height - bt - bb - pt - pb]
    ] as [string, number, number, number, number][]) {
      if (w > 0 && h > 0) add(nodes, kind, x, y, w, h, "#a78bfa30")
    }
    const mt = Math.max(0, number(style.marginTop) * sy), mb = Math.max(0, number(style.marginBottom) * sy)
    const ml = Math.max(0, number(style.marginLeft) * sx), mr = Math.max(0, number(style.marginRight) * sx)
    for (const [kind, x, y, w, h] of [
      ["margin-top", left, top - mt, rect.width, mt], ["margin-bottom", left, bottom, rect.width, mb],
      ["margin-left", left - ml, top, ml, rect.height], ["margin-right", right, top, mr, rect.height]
    ] as [string, number, number, number, number][]) {
      if (w > 0 && h > 0) add(nodes, kind, x, y, w, h, "#fb923c20")
    }
    type Gap = { distance: number; start: number; end: number; cross: number; horizontal: boolean; source: string }
    const gaps = new Map<string, Gap>()
    const parent = element.parentElement
    if (parent) {
      const bounds = parent.getBoundingClientRect()
      const parentStyle = parent.ownerDocument.defaultView!.getComputedStyle(parent)
      const px = bounds.width / ((parent as HTMLElement).offsetWidth || bounds.width || 1)
      const py = bounds.height / ((parent as HTMLElement).offsetHeight || bounds.height || 1)
      const edges = {
        left: bounds.left + origin.x + number(parentStyle.borderLeftWidth) * px,
        right: bounds.right + origin.x - number(parentStyle.borderRightWidth) * px,
        top: bounds.top + origin.y + number(parentStyle.borderTopWidth) * py,
        bottom: bounds.bottom + origin.y - number(parentStyle.borderBottomWidth) * py
      }
      if (bounds.width > 0 && bounds.height > 0) {
        gaps.set("left", { distance: left - edges.left, start: edges.left, end: left, cross: (top + bottom) / 2, horizontal: true, source: "parent" })
        gaps.set("right", { distance: edges.right - right, start: right, end: edges.right, cross: (top + bottom) / 2, horizontal: true, source: "parent" })
        gaps.set("top", { distance: top - edges.top, start: edges.top, end: top, cross: (left + right) / 2, horizontal: false, source: "parent" })
        gaps.set("bottom", { distance: edges.bottom - bottom, start: bottom, end: edges.bottom, cross: (left + right) / 2, horizontal: false, source: "parent" })
      }
      const consider = (side: string, gap: Gap) => {
        const previous = gaps.get(side)
        if (gap.distance >= 0 && (!previous || previous.distance < 0 || gap.distance < previous.distance)) gaps.set(side, gap)
      }
      // Adjacent DOM siblings cover normal flex/grid layouts without walking a huge document.
      for (const direction of ["previousElementSibling", "nextElementSibling"] as const) {
        let sibling = element[direction]
        for (let count = 0; sibling && count < 24; count++, sibling = sibling[direction]) {
          const peer = sibling.getBoundingClientRect()
          if (peer.width <= 0 || peer.height <= 0) continue
          const visibility = sibling.ownerDocument.defaultView!.getComputedStyle(sibling).visibility
          if (visibility === "hidden" || visibility === "collapse") continue
          const l = peer.left + origin.x, r = peer.right + origin.x, t = peer.top + origin.y, b = peer.bottom + origin.y
          const verticalOverlap = Math.min(bottom, b) - Math.max(top, t)
          const horizontalOverlap = Math.min(right, r) - Math.max(left, l)
          if (verticalOverlap > 0) {
            const cross = Math.max(top, t) + verticalOverlap / 2
            if (r <= left) consider("left", { distance: left - r, start: r, end: left, cross, horizontal: true, source: "sibling" })
            if (l >= right) consider("right", { distance: l - right, start: right, end: l, cross, horizontal: true, source: "sibling" })
          }
          if (horizontalOverlap > 0) {
            const cross = Math.max(left, l) + horizontalOverlap / 2
            if (b <= top) consider("top", { distance: top - b, start: b, end: top, cross, horizontal: false, source: "sibling" })
            if (t >= bottom) consider("bottom", { distance: t - bottom, start: bottom, end: t, cross, horizontal: false, source: "sibling" })
          }
        }
      }
    }
    for (const [side, gap] of gaps) {
      if (gap.distance < .5) continue
      const { start, end, cross, horizontal } = gap
      const line = add(nodes, "gap-line", horizontal ? start : cross, horizontal ? cross : start, horizontal ? end - start : 1, horizontal ? 1 : end - start, "#ff1765")
      line.dataset.side = side
      line.dataset.source = gap.source
      for (const point of [start, end]) add(nodes, "gap-cap", horizontal ? point : cross - 3, horizontal ? cross - 3 : point, horizontal ? 1 : 7, horizontal ? 7 : 1, "#ff1765")
      const label = badge(nodes, "gap", `${format(gap.distance)} px`, horizontal ? (start + end) / 2 : cross + 5, horizontal ? cross - 24 : (start + end) / 2 - 10, "#ff1765")
      label.dataset.side = side
      label.dataset.source = gap.source
    }
    layer.replaceChildren(nodes)
  }
  const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(render) }
  const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule)
  return {
    draw(element: Element) {
      if (target !== element) {
        target = element
        resize?.disconnect()
        resize?.observe(element)
        if (element.parentElement) resize?.observe(element.parentElement)
      }
      schedule()
    },
    clear() { target = undefined; resize?.disconnect(); if (frame) cancelAnimationFrame(frame); frame = 0; layer.replaceChildren() },
    dispose() { disposed = true; resize?.disconnect(); if (frame) cancelAnimationFrame(frame); layer.remove() }
  }
}
