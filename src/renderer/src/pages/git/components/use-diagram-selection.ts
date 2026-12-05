import { useLayoutEffect, type RefObject } from "react"

/** Both renderers update SVG asynchronously; selection changes must not rebuild their layouts. */
export function useDiagramSelection(root: RefObject<HTMLDivElement | null>, hash: string | undefined) {
  useLayoutEffect(() => {
    if (!root.current) return
    let revealed: Element | undefined
    const mark = (container: Element) => {
      const nodes = [...container.querySelectorAll<HTMLElement | SVGElement>("[data-commit-hash]")]
      if (container.matches("[data-commit-hash]")) nodes.push(container as HTMLElement | SVGElement)
      nodes.forEach((node) => {
        const selected = node.dataset.commitHash === hash
        if (node.dataset.selected !== String(selected)) node.dataset.selected = String(selected)
        if (node.getAttribute("role") === "button" && node.getAttribute("aria-pressed") !== String(selected)) node.setAttribute("aria-pressed", String(selected))
      })
    }
    const reveal = () => {
      const node = root.current?.querySelector<SVGElement>('[data-selected="true"][role="button"]')
      const viewport = root.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]")
      if (!node || !viewport || node === revealed) return
      const bounds = node.getBoundingClientRect(),
        frame = viewport.getBoundingClientRect()
      if (!frame.width || !frame.height) return
      revealed = node
      // Scroll only the diagram's own viewport. scrollIntoView would also move
      // the carousel/outer page while an outgoing slide is still animating.
      viewport.scrollBy({
        top: bounds.top < frame.top ? bounds.top - frame.top - 16 : bounds.bottom > frame.bottom ? bounds.bottom - frame.bottom + 16 : 0,
        left: bounds.left < frame.left ? bounds.left - frame.left - 16 : bounds.right > frame.right ? bounds.right - frame.right + 16 : 0,
        behavior: "auto"
      })
    }
    mark(root.current)
    reveal()
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) mark(node)
      reveal()
    })
    observer.observe(root.current, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [root, hash])
}
