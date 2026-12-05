import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useFitHistoryDiagram } from "@/pages/git/components/use-fit-history-diagram"

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it("fits asynchronously rendered graph bounds and updates after a layout change", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
  let box = { x: -10, y: -5, width: 1800, height: 2400 }
  const getBBox = vi.fn(() => box)
  function Graph({ visible, version = 0 }: { visible: boolean; version?: number }) {
    const ref = useFitHistoryDiagram()
    return <div ref={ref}>{visible && <svg ref={node => { if (node) node.getBBox = getBBox as any }}><g transform={`translate(${version}, 0)`} /></svg>}</div>
  }
  const view = render(<Graph visible={false} />)
  view.rerender(<Graph visible />)
  const svg = view.container.querySelector("svg")!
  await waitFor(() => expect(svg.getAttribute("viewBox")).toBe("-26 -21 1832 2432"))
  expect(svg.getAttribute("preserveAspectRatio")).toBe("xMinYMin meet")
  expect(svg.style.width).toBe("1832px")
  expect(svg.style.height).toBe("2432px")
  box = { x: 0, y: 0, width: 900, height: 600 }
  view.rerender(<Graph visible version={1} />)
  await waitFor(() => expect(svg.getAttribute("viewBox")).toBe("-16 -16 932 632"))
  expect(svg.style.width).toBe("932px")
  expect(svg.style.height).toBe("632px")
})


it("keeps tall graphs at native size and leaves vertical wheel scrolling to the browser", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
  function Graph() {
    const ref = useFitHistoryDiagram()
    return <div ref={node => {
      ref.current = node
      if (node) Object.defineProperties(node, { clientWidth: { value: 600 }, clientHeight: { value: 312 }, scrollWidth: { value: 1800 } })
    }}><svg ref={node => { if (node) node.getBBox = () => ({ x: 0, y: 0, width: 1768, height: 1200 }) as DOMRect }} /></div>
  }
  const view = render(<Graph />)
  const viewport = view.container.firstElementChild as HTMLDivElement
  await waitFor(() => expect(viewport.querySelector("svg")!.style.width).toBe("1800px"))
  expect(viewport.querySelector("svg")!.style.height).toBe("1232px")
  expect(fireEvent.wheel(viewport, { deltaY: 100 })).toBe(true)
  expect(viewport.scrollLeft).toBe(0)
})
