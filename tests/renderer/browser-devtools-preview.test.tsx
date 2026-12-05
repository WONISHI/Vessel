import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { markGuestReady } from "@/pages/browser/guest-lifecycle"
import type { WebviewTag } from "electron"
import { BrowserDevtoolsPane } from "@/pages/browser/components/browser-page/browser-devtools-pane"
import type { BrowserPageModel } from "@/pages/browser/components/browser-page/hooks/use-browser-page"
import { attachResourceBrowser, detachResourceBrowser, finishResourceLayerMotion, getResourceBrowser, setResourceContent, showResourceLayer, useResourceBrowser } from "@/features/resource-browser/state"

afterEach(() => { act(() => { detachResourceBrowser(); setResourceContent(null, null) }); cleanup(); vi.unstubAllGlobals() })
it("shows the occluded console frame and removes it when the live view returns", () => {
  let receive!: (value: { id: number; image?: string; occluded?: boolean }) => void
  const unsubscribe = vi.fn()
  vi.stubGlobal("electronAPI", { onBrowserDevtoolsPreview: (callback: typeof receive) => { receive = callback; return unsubscribe } })
  const guest = Object.assign(document.createElement("webview"), { getWebContentsId: () => 7 }) as unknown as WebviewTag
  document.body.append(guest)
  markGuestReady(guest, true)
  const b = { tab: { id: "one", url: "https://example.test" }, views: { current: new Map([["one", guest]]) }, dock: "bottom", consoleFont: "Menlo", consoleSize: 13, devtoolsHost: { current: null }, setDevtoolsOpen: vi.fn(), setDock: vi.fn(), setConsoleFont: vi.fn(), setConsoleSize: vi.fn() } as unknown as BrowserPageModel
  const view = render(<BrowserDevtoolsPane b={b} />)
  act(() => receive({ id: 8, image: "unrelated" }))
  expect(screen.queryByAltText("被浮层遮挡的控制台画面")).toBeNull()
  act(() => receive({ id: 7, occluded: true }))
  expect(screen.getByRole("status").textContent).toContain("关闭浮层")
  act(() => receive({ id: 7, image: "data:image/png;base64,console" }))
  expect(screen.getByAltText("被浮层遮挡的控制台画面").getAttribute("src")).toBe("data:image/png;base64,console")
  expect(screen.getByAltText("被浮层遮挡的控制台画面").className).toContain('object-contain')
  view.rerender(<BrowserDevtoolsPane b={{ ...b, dock: 'right' }} />)
  expect(screen.queryByAltText("被浮层遮挡的控制台画面")).toBeNull()
  act(() => receive({ id: 7, image: "data:image/png;base64,right" }))
  expect(screen.getByAltText("被浮层遮挡的控制台画面").getAttribute('src')).toBe('data:image/png;base64,right')
  act(() => receive({ id: 7 }))
  expect(screen.queryByAltText("被浮层遮挡的控制台画面")).toBeNull()
  expect(screen.queryByRole("status")).toBeNull()
  guest.remove()
  view.unmount()
  expect(unsubscribe).toHaveBeenCalledTimes(2) // Redocking replaces the preview subscription; unmount releases the new one.
})

it("retains its DOM snapshot during page transitions even when normal visibility sync clears portal previews", async () => {
  const { pageTransitionSurfaces } = await import("@/lib/page-transition-surfaces")
  let receive!: (value: { id: number; image?: string }) => void
  const transition = vi.fn(async (_token: number, preparing: boolean) => preparing ? { id: 7, image: "data:image/png;base64,transition" } : undefined)
  vi.stubGlobal("electronAPI", { setBrowserDevtoolsTransition: transition, onBrowserDevtoolsPreview: (cb: typeof receive) => { receive = cb; return () => {} } })
  const guest = Object.assign(document.createElement("webview"), { getWebContentsId: () => 7 }) as unknown as WebviewTag
  document.body.append(guest); markGuestReady(guest, true)
  const b = { tab: { id: "one" }, views: { current: new Map([["one", guest]]) }, dock: "right", consoleFont: "Menlo", consoleSize: 13, devtoolsHost: { current: null }, setDevtoolsOpen: vi.fn(), setDock: vi.fn(), setConsoleFont: vi.fn(), setConsoleSize: vi.fn() } as unknown as BrowserPageModel
  const view = render(<BrowserDevtoolsPane b={b} />)
  const surface = pageTransitionSurfaces()[0]
  await act(() => surface.prepare(1))
  act(() => receive({ id: 7 }))
  expect(screen.getByAltText("被浮层遮挡的控制台画面").getAttribute("src")).toBe("data:image/png;base64,transition")
  await act(() => surface.finish(1))
  expect(screen.queryByAltText("被浮层遮挡的控制台画面")).toBeNull()
  expect(transition.mock.calls).toEqual([[1, true], [1, false]])
  view.unmount(); guest.remove()
  expect(pageTransitionSurfaces()).toHaveLength(0)
})

it.each(["top", "bottom", "left", "right"] as const)("keeps the %s console frame inside its moving browser on both exit and entry", async dock => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }))
  let receive!: (value: { id: number; image?: string }) => void
  const transition = vi.fn(async (_token: number, preparing: boolean) => preparing ? { id: 7, image: "data:image/png;base64,console-motion" } : undefined)
  vi.stubGlobal("electronAPI", { setBrowserDevtoolsTransition: transition, onBrowserDevtoolsPreview: (cb: typeof receive) => { receive = cb; return vi.fn() } })
  const guest = Object.assign(document.createElement("webview"), { getWebContentsId: () => 7 }) as unknown as WebviewTag
  document.body.append(guest); markGuestReady(guest, true)
  const b = { tab: { id: "one", url: "https://example.test" }, views: { current: new Map([["one", guest]]) }, dock, consoleFont: "Menlo", consoleSize: 13, devtoolsHost: { current: null }, setDevtoolsOpen: vi.fn(), setDock: vi.fn(), setConsoleFont: vi.fn(), setConsoleSize: vi.fn() } as unknown as BrowserPageModel
  function MovingBrowser() {
    const { motion } = useResourceBrowser()
    return <div data-resource-layer-motion={motion ? motion.from === "browser" ? "outgoing" : "incoming" : undefined}><BrowserDevtoolsPane b={b} /></div>
  }
  render(<MovingBrowser />)
  act(() => { setResourceContent(document.body, { left: 0, top: 0, width: 1000, height: 700 }); attachResourceBrowser() })
  try {
    for (const [front, role] of [["resources", "outgoing"], ["browser", "incoming"]] as const) {
      await act(async () => showResourceLayer(front))
      const image = screen.getByAltText("被浮层遮挡的控制台画面")
      expect(image.closest("[data-resource-layer-motion]")?.getAttribute("data-resource-layer-motion")).toBe(role)
      // Visibility updates during motion may clear ordinary occlusion previews.
      act(() => receive({ id: 7 }))
      expect(screen.getByAltText("被浮层遮挡的控制台画面")).toBe(image)
      await act(async () => finishResourceLayerMotion(getResourceBrowser().motion!.id))
      expect(screen.queryByAltText("被浮层遮挡的控制台画面")).toBeNull()
    }
    expect(transition.mock.calls.map(([, preparing]) => preparing)).toEqual([true, false, true, false])
    expect(guest.isConnected).toBe(true)
  } finally { act(detachResourceBrowser); guest.remove() }
})

it("does not prepare a separate console window for browser layer animation", async () => {
  const { pageTransitionSurfaces } = await import("@/lib/page-transition-surfaces")
  const transition = vi.fn()
  vi.stubGlobal("electronAPI", { setBrowserDevtoolsTransition: transition })
  const b = { tab: { id: "one", url: "https://example.test" }, views: { current: new Map() }, dock: "detached", consoleFont: "Menlo", consoleSize: 13, devtoolsHost: { current: null }, setDevtoolsOpen: vi.fn(), setDock: vi.fn(), setConsoleFont: vi.fn(), setConsoleSize: vi.fn() } as unknown as BrowserPageModel
  render(<BrowserDevtoolsPane b={b} />)
  expect(pageTransitionSurfaces()).toHaveLength(0)
  expect(transition).not.toHaveBeenCalled()
})

it('acknowledges a preview only after decoding and two paint frames, cancelling stale images', async () => {
  vi.useFakeTimers()
  let receive!: (value: { id: number; image?: string; token?: number }) => void
  let decoded!: () => void
  const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode')
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: () => new Promise<void>(resolve => { decoded = resolve }) })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 16))
  const ready = vi.fn(async () => {})
  vi.stubGlobal('electronAPI', { setBrowserDevtoolsPreviewReady: ready, onBrowserDevtoolsPreview: (callback: typeof receive) => { receive = callback; return () => {} } })
  const guest = Object.assign(document.createElement('webview'), { getWebContentsId: () => 7 }) as unknown as WebviewTag
  document.body.append(guest); markGuestReady(guest, true)
  const b = { tab: { id: 'one' }, views: { current: new Map([['one', guest]]) }, dock: 'right', devtoolsHost: { current: null }, setDevtoolsOpen: vi.fn(), setDock: vi.fn(), setConsoleFont: vi.fn(), setConsoleSize: vi.fn() } as unknown as BrowserPageModel
  const view = render(<BrowserDevtoolsPane b={b} />)
  try {
    act(() => receive({ id: 7, image: 'first', token: 1 }))
    expect(ready).not.toHaveBeenCalled()
    await act(async () => { decoded(); await Promise.resolve(); await vi.advanceTimersByTimeAsync(32) })
    expect(ready).toHaveBeenCalledExactlyOnceWith(1)
    act(() => receive({ id: 7, image: 'second', token: 2 }))
    act(() => receive({ id: 7 }))
    await act(async () => { decoded(); await Promise.resolve(); await vi.advanceTimersByTimeAsync(32) })
    expect(ready).toHaveBeenCalledTimes(1)
  } finally {
    view.unmount(); guest.remove(); vi.useRealTimers()
    if (original) Object.defineProperty(HTMLImageElement.prototype, 'decode', original)
    else delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode
  }
})
