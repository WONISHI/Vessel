import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createElementMeasurements } from "@/pages/browser/element-measurements"

let nextFrame = 0
const frames = new Map<number, FrameRequestCallback>()
const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(0)) }
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame }))
  vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => frames.delete(id)))
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
})
afterEach(() => { frames.clear(); document.body.replaceChildren(); vi.unstubAllGlobals() })
const bounds = (element: Element, left: number, top: number, width: number, height: number) => vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => {} })
function fixture(origin = { x: 0, y: 0 }) {
  const parent = document.createElement("section")
  parent.style.border = "2px solid"
  const previous = document.createElement("div"), target = document.createElement("button"), next = document.createElement("div")
  target.style.cssText = "padding:8px 12px;border:1px solid;margin:4px 6px"
  parent.append(previous, target, next)
  const host = document.createElement("div")
  document.body.append(parent, host)
  const root = host.attachShadow({ mode: "open" })
  const rect = bounds(target, 118, 140, 100, 40)
  bounds(parent, 100, 100, 400, 300)
  bounds(previous, 118, 110, 100, 14)
  bounds(next, 250, 140, 80, 40)
  const overlay = createElementMeasurements(root, () => origin)
  return { parent, previous, target, next, root, rect, overlay }
}

it("shows dimensions, box-model regions, nearest sibling gaps and parent spacing together", () => {
  const { root, target, overlay } = fixture()
  overlay.draw(target)
  overlay.draw(target)
  expect(requestAnimationFrame).toHaveBeenCalledTimes(1)
  flush()
  expect(root.querySelector('[data-measure="size"]')?.textContent).toBe("100 × 40 · px")
  const gap = (side: string) => root.querySelector<HTMLElement>(`[data-measure="gap"][data-side="${side}"]`)!
  expect([gap("left").textContent, gap("left").dataset.source]).toEqual(["16 px", "parent"])
  expect([gap("top").textContent, gap("top").dataset.source]).toEqual(["16 px", "sibling"])
  expect([gap("right").textContent, gap("right").dataset.source]).toEqual(["32 px", "sibling"])
  expect(gap("bottom").textContent).toBe("218 px")
  expect(root.querySelector<HTMLElement>('[data-measure="padding-top"]')!.style.height).toBe("8px")
  expect([...root.querySelectorAll('[data-measure="padding-label"]')].map(node => node.textContent)).toEqual(["上 8 px", "下 8 px", "左 12 px", "右 12 px"])
  expect(root.querySelectorAll('[data-measure="padding-line"]')).toHaveLength(4)
  expect(root.querySelector<HTMLElement>('[data-measure="margin-left"]')!.style.width).toBe("6px")
  expect(root.querySelectorAll('[data-measure="corner"]')).toHaveLength(4)
  expect(target.style.padding).toBe("8px 12px")
  overlay.dispose()
})

it("labels thin input padding on all four sides and keeps zero-padding sides unlabelled", () => {
  const { root, target, overlay } = fixture()
  target.style.cssText = "padding:6px 16px;border:0;margin:0"
  bounds(target, 100, 100, 276, 36)
  overlay.draw(target); flush()
  const label = (side: string) => root.querySelector<HTMLElement>(`[data-measure="padding-label"][data-side="${side}"]`)!
  expect(label("top").textContent).toBe("上 6 px")
  expect(label("bottom").textContent).toBe("下 6 px")
  expect(label("left").textContent).toBe("左 16 px")
  expect(label("right").textContent).toBe("右 16 px")
  expect(Number.parseFloat(label("top").style.top)).toBeLessThan(100)
  expect(root.querySelector('[data-measure="padding-leader"]')).toBeTruthy()
  expect(target.style.padding).toBe("6px 16px")
  target.style.padding = "0px"
  overlay.draw(target); flush()
  expect(root.querySelectorAll('[data-measure="padding-label"]')).toHaveLength(0)
  expect(root.querySelectorAll('[data-measure="padding-line"]')).toHaveLength(0)
  overlay.dispose()
})

it("keeps fractional CSS padding values while scaling geometry in a frame", () => {
  const { root, target, overlay } = fixture({ x: 30, y: 40 })
  target.style.cssText = "padding:6.5px 0 10px 16.25px;border:1px solid"
  Object.defineProperties(target, { offsetWidth: { value: 100 }, offsetHeight: { value: 40 } })
  bounds(target, 100, 100, 200, 80)
  overlay.draw(target); flush()
  const top = root.querySelector<HTMLElement>('[data-measure="padding-line"][data-side="top"]')!
  expect(top.style.height).toBe("13px")
  expect(top.style.top).toBe("142px")
  expect(root.querySelector('[data-measure="padding-label"][data-side="top"]')?.textContent).toBe("上 6.5 px")
  expect(root.querySelector('[data-measure="padding-label"][data-side="left"]')?.textContent).toBe("左 16.25 px")
  expect(root.querySelector('[data-measure="padding-label"][data-side="right"]')).toBeNull()
  overlay.dispose()
})

it("translates same-origin frame coordinates and redraws after scrolling/layout changes", () => {
  const { root, target, overlay, rect } = fixture({ x: 30, y: 40 })
  overlay.draw(target); flush()
  const line = () => root.querySelector<HTMLElement>('[data-measure="gap-line"][data-side="left"]')!
  expect(line().style.left).toBe("132px")
  expect(root.querySelector<HTMLElement>('[data-measure="size"]')!.style.top).toBe("225px")
  rect.mockReturnValue({ left: 118, top: 130, width: 100, height: 40, right: 218, bottom: 170 } as DOMRect)
  overlay.draw(target); flush()
  expect(line().style.top).toBe("190px")
  overlay.dispose()
})

it("skips hidden siblings and does not mistake overlapping boxes for positive gaps", () => {
  const { root, target, next, overlay } = fixture()
  next.style.visibility = "hidden"
  overlay.draw(target); flush()
  expect(root.querySelector('[data-measure="gap"][data-side="right"]')?.textContent).toBe("280 px")
  next.style.visibility = "visible"
  bounds(next, 200, 140, 80, 40)
  overlay.draw(target); flush()
  expect(root.querySelector('[data-measure="gap"][data-side="right"]')?.textContent).toBe("280 px")
  overlay.dispose()
})

it("cancels pending work on clear/exit and removes measurements when the target disappears", () => {
  const { root, target, overlay } = fixture()
  overlay.draw(target)
  overlay.clear(); flush()
  expect(root.querySelector('[data-measure="size"]')).toBeNull()
  overlay.draw(target); flush()
  target.remove(); overlay.draw(target); flush()
  expect(root.querySelector('[data-measure="size"]')).toBeNull()
  overlay.draw(document.body)
  overlay.dispose(); flush()
  expect(root.querySelector(".element-measurements")).toBeNull()
  expect(frames.size).toBe(0)
})
