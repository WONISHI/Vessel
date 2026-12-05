import { createRef } from "react"
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useBrowserActions } from "@/pages/browser/components/browser-page/hooks/use-browser-actions"
import type { BrowserState } from "@/pages/browser/components/browser-page/hooks/use-browser-state"
import { newTab } from "@/pages/browser/components/index-shared"

vi.mock("@/pages/browser/components/browser-page/hooks/use-browser-find", () => ({ useBrowserFind: vi.fn() }))
vi.mock("@/pages/browser/components/browser-page/hooks/use-browser-tab-shortcuts", () => ({ useBrowserTabShortcuts: vi.fn() }))

const sync = vi.fn(async () => {})
let bounds = { x: 600, y: 100, width: 400, height: 500 }
beforeEach(() => {
  vi.useFakeTimers()
  sync.mockClear()
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
  vi.stubGlobal("electronAPI", { setBrowserDevtools: sync, onBrowserFind: () => vi.fn(), onBrowserNewTab: () => vi.fn(), setBrowserQuickControlsEnabled: vi.fn(async () => {}) })
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ ...bounds, left: bounds.x, top: bounds.y, right: bounds.x + bounds.width, bottom: bounds.y + bounds.height }) as DOMRect)
})
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

function model(dock: BrowserState["dock"]) {
  const guest = Object.assign(document.createElement("webview"), { getWebContentsId: () => 7 })
  const tab = { ...newTab(), id: "one", url: "https://example.test", ready: true }
  return { tab, tabs: [tab], views: { current: new Map([[tab.id, guest]]) }, devtoolsHost: createRef<HTMLDivElement>(), findInput: createRef<HTMLInputElement>(), devtoolsOpen: true, dock,
    consoleFont: "Menlo", consoleSize: 13, consoleLanguage: "zh", browserFullscreen: true, toolbarCollapsed: false,
    setDevtoolsOpen: vi.fn(), setAllTabs: vi.fn(), setTabs: vi.fn(), setActive: vi.fn(), setInput: vi.fn(), setSplit: vi.fn(), setFindOpen: vi.fn(), setFindPosition: vi.fn(), setToolbarCollapsed: vi.fn(), setBrowserFullscreen: vi.fn()
  } as unknown as BrowserState
}
function Browser({ state, moving, visible = true }: { state: BrowserState; moving: boolean; visible?: boolean }) {
  const { devtoolsHost } = state
  useBrowserActions(state, visible, true, moving)
  return <div ref={devtoolsHost} />
}

it.each(["top", "bottom", "left", "right"] as const)("moves the %s console via its preview and restores native coordinates after the layer settles", dock => {
  const state = model(dock)
  bounds = { x: 600, y: 100, width: 400, height: 500 }
  const view = render(<Browser state={state} moving={false} />)
  expect(sync).toHaveBeenLastCalledWith(7, bounds, expect.objectContaining({ hidden: false, detached: false }))
  // CSS transforms alter client rects without a ResizeObserver notification.
  bounds = { x: 720, y: 120, width: 360, height: 450 }
  view.rerender(<Browser state={state} moving />)
  expect(sync).toHaveBeenLastCalledWith(7, bounds, expect.objectContaining({ hidden: true, occluded: false }))
  bounds = { x: 580, y: 100, width: 420, height: 500 }
  view.rerender(<Browser state={state} moving={false} />)
  expect(sync).toHaveBeenLastCalledWith(7, bounds, expect.objectContaining({ hidden: false, occluded: false }))
  view.rerender(<Browser state={state} moving />)
  view.rerender(<Browser state={state} moving={false} visible={false} />)
  expect(sync).toHaveBeenLastCalledWith(7, bounds, expect.objectContaining({ hidden: true }))
  vi.advanceTimersByTime(100)
  expect(sync.mock.calls.every(([id]) => id === 7)).toBe(true) // The console session is never closed/reopened.
})

it("does not hide, resize or resync a detached console just because its browser layer moves", () => {
  const state = model("detached")
  const view = render(<Browser state={state} moving={false} />)
  const calls = sync.mock.calls.length
  view.rerender(<Browser state={state} moving />)
  view.rerender(<Browser state={state} moving={false} />)
  vi.advanceTimersByTime(100)
  expect(sync.mock.calls).toHaveLength(calls)
  expect(sync).toHaveBeenLastCalledWith(7, bounds, expect.objectContaining({ hidden: false, detached: true }))
})

it("keeps the console interactive above bottom transit, follows resizing and restores its full height on close", async () => {
  const sheet = document.createElement("div")
  sheet.dataset.transitContainer = ""; sheet.setAttribute("role", "dialog"); sheet.dataset.state = "open"
  const surface = document.createElement("div")
  surface.className = "transit-sheet"; surface.dataset.transitSurface = "bottom"
  let top = 400
  surface.getBoundingClientRect = () => ({ left: 0, right: 1000, top, bottom: 700, width: 1000, height: 700 - top }) as DOMRect
  sheet.append(surface); document.body.append(sheet)
  bounds = { x: 600, y: 100, width: 400, height: 500 }
  try {
    render(<Browser state={model("right")} moving={false} />)
    expect(sync).toHaveBeenLastCalledWith(7, { ...bounds, height: 300 }, expect.objectContaining({ hidden: false, occluded: false }))
    top = 450 // Geometry changes during dragging/animation without a ResizeObserver callback.
    await act(() => vi.advanceTimersByTimeAsync(40))
    expect(sync).toHaveBeenLastCalledWith(7, { ...bounds, height: 350 }, expect.objectContaining({ hidden: false, occluded: false }))
    sheet.remove()
    await act(() => vi.advanceTimersByTimeAsync(40))
    expect(sync).toHaveBeenLastCalledWith(7, bounds, expect.objectContaining({ hidden: false, occluded: false }))
    expect(sync.mock.calls.every(([id]) => id === 7)).toBe(true)
  } finally { sheet.remove() }
})
