import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useState } from "react"
import { BrowserQuickControls } from "@/pages/browser/components/browser-page/browser-quick-controls"
import type { BrowserPageModel } from "@/pages/browser/components/browser-page/hooks/use-browser-page"

const resized = new Map<Element, () => void>()
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("innerWidth", 1000)
  vi.stubGlobal("innerHeight", 700)
  vi.stubGlobal("PointerEvent", class extends MouseEvent {
    readonly pointerId: number
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1 }
  })
  vi.stubGlobal("ResizeObserver", class {
    constructor(private callback: () => void) {}
    observe = (element: Element) => { resized.set(element, this.callback) }
    unobserve = (element: Element) => { resized.delete(element) }
    disconnect = () => { for (const [element, callback] of resized) if (callback === this.callback) resized.delete(element) }
  })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); resized.clear() })

function setup() {
  const views = { current: new Map() }
  function Harness() {
    const [open, setOpen] = useState(true)
    const b = {
      tab: { id: "first", title: "当前网页", url: "https://first.test/" }, tabs: [], views,
      addressResetVersion: 0, browserFullscreen: true, setQuickControlsOpen: setOpen,
      add: vi.fn(), setActive: vi.fn(), setInput: vi.fn(), navigate: vi.fn(),
      setBrowserFullscreen: vi.fn(), setToolbarCollapsed: vi.fn(), reloadTab: vi.fn(), update: vi.fn()
    } as unknown as BrowserPageModel
    return open && <BrowserQuickControls b={b} />
  }
  const rendered = render(<Harness />)
  const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
  vi.spyOn(popup, "getBoundingClientRect").mockImplementation(() => {
    const left = popup.style.left ? parseFloat(popup.style.left) : 180
    const top = popup.style.top ? parseFloat(popup.style.top) : 48
    const width = 640, height = popup.querySelector("section") ? 240 : 32
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect
  })
  const handle = screen.getByRole("button", { name: "移动搜索栏" })
  let capture: number | undefined
  handle.setPointerCapture = vi.fn(id => { capture = id })
  handle.hasPointerCapture = vi.fn(id => capture === id)
  handle.releasePointerCapture = vi.fn(() => { capture = undefined })
  const down = (options = {}) => fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 820, clientY: 64, ...options })
  const move = (clientX: number, clientY: number, pointerId = 1) => fireEvent.pointerMove(window, { pointerId, clientX, clientY })
  const hold = () => { down(); act(() => vi.advanceTimersByTime(350)) }
  return { ...rendered, popup, handle, down, move, hold }
}

it("moves the whole palette only after a long press, preserving the input and stopping on release", () => {
  const { popup, handle, down, move } = setup()
  const field = screen.getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
  fireEvent.change(field, { target: { value: "unsubmitted draft" } })
  down()
  act(() => vi.advanceTimersByTime(349))
  expect(handle.getAttribute("aria-pressed")).toBe("false")
  move(822, 65)
  expect(popup.style.left).toBe("")
  act(() => vi.advanceTimersByTime(1))
  expect(handle.getAttribute("aria-pressed")).toBe("true")
  expect(document.body.classList.contains("browser-quick-controls-dragging")).toBe(true)
  move(920, 184)
  expect(popup.style.left).toBe("280px")
  expect(popup.style.top).toBe("168px")
  expect(popup.style.transform).toBe("none")
  expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(field)
  expect(field.value).toBe("unsubmitted draft")
  expect(document.activeElement).toBe(field)
  fireEvent.pointerUp(window, { pointerId: 1 })
  expect(handle.releasePointerCapture).toHaveBeenCalledWith(1)
  expect(handle.getAttribute("aria-pressed")).toBe("false")
  expect(document.body.classList.contains("browser-quick-controls-dragging")).toBe(false)
  move(850, 100)
  expect(popup.style.left).toBe("280px")
})

it("keeps the whole palette reachable at the window edges, after resizing and when expanding tabs", () => {
  const { popup, hold, move } = setup()
  hold()
  move(4000, 4000)
  expect(popup.style.left).toBe("352px")
  expect(popup.style.top).toBe("660px")
  move(-4000, -4000)
  expect(popup.style.left).toBe("8px")
  expect(popup.style.top).toBe("8px")
  move(4000, 4000)
  vi.stubGlobal("innerWidth", 800)
  vi.stubGlobal("innerHeight", 500)
  fireEvent.resize(window)
  expect(popup.style.left).toBe("152px")
  expect(popup.style.top).toBe("460px")
  expect(document.body.classList.contains("browser-quick-controls-dragging")).toBe(false)
  fireEvent.click(screen.getByRole("button", { name: "查看标签页" }))
  act(() => resized.get(popup)?.())
  expect(popup.style.top).toBe("252px")
  expect(popup.style.left).toBe("152px")
})

it("does not move on short presses, secondary clicks or movement before the hold completes", () => {
  const { popup, handle, down, move } = setup()
  down({ button: 2 })
  act(() => vi.advanceTimersByTime(500))
  expect(handle.setPointerCapture).not.toHaveBeenCalled()
  down()
  act(() => vi.advanceTimersByTime(100))
  fireEvent.pointerUp(window, { pointerId: 1 })
  act(() => vi.advanceTimersByTime(500))
  expect(handle.getAttribute("aria-pressed")).toBe("false")
  down()
  move(835, 64)
  act(() => vi.advanceTimersByTime(500))
  move(920, 184)
  expect(popup.style.left).toBe("")
  expect(document.body.classList.contains("browser-quick-controls-dragging")).toBe(false)
})

it("ignores other pointers during a drag", () => {
  const { popup, handle, hold, move } = setup()
  hold()
  move(920, 184, 2)
  fireEvent.pointerUp(window, { pointerId: 2 })
  expect(popup.style.left).toBe("")
  expect(handle.getAttribute("aria-pressed")).toBe("true")
  move(920, 184)
  expect(popup.style.left).toBe("280px")
})

it.each(["pointercancel", "blur", "lostpointercapture", "unmount"])("cleans up dragging and pointer capture on %s", event => {
  const { popup, handle, hold, move, unmount } = setup()
  hold()
  if (event === "unmount") unmount()
  else if (event === "blur") fireEvent(window, new Event("blur"))
  else fireEvent(event === "lostpointercapture" ? handle : window, new PointerEvent(event, { pointerId: 1, bubbles: true }))
  expect(document.body.classList.contains("browser-quick-controls-dragging")).toBe(false)
  expect(handle.releasePointerCapture).toHaveBeenCalledWith(1)
  move(920, 184)
  expect(popup.style.left).toBe("")
})
