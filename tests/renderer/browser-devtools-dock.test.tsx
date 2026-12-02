import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useBrowserPage } from "@/pages/browser/components/browser-page/hooks/use-browser-page"

vi.mock("@vessel/react-router", () => ({ useRouter: () => ({ push: vi.fn() }) }))

let closeDetached: () => void
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  Object.defineProperty(window, "electronAPI", { configurable: true, value: {
    syncBrowserBookmarks: vi.fn(async () => {}),
    setBrowserDevtools: vi.fn(async () => {}),
    onBrowserNewTab: vi.fn(() => vi.fn()),
    onBrowserDevtoolsClosed: vi.fn((handler: () => void) => { closeDetached = handler; return vi.fn() })
  } })
})
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear() })
it("defaults to Chinese and remembers the selected DevTools language across remounts", () => {
  const page = renderHook(() => useBrowserPage(false))
  expect(page.result.current.consoleLanguage).toBe("zh")
  act(() => page.result.current.setConsoleLanguage("en-US"))
  expect(localStorage.getItem("browser-devtools-language")).toBe("en-US")
  page.unmount()
  const reopened = renderHook(() => useBrowserPage(false))
  expect(reopened.result.current.consoleLanguage).toBe("en-US")
})

it.each(["detached", "left", "right", "bottom"])("remembers %s after close, reopen and browser remount, including inspect", (dock) => {
  const page = renderHook(() => useBrowserPage(false))
  act(() => { page.result.current.setDock(dock); page.result.current.setDevtoolsOpen(true) })
  expect(localStorage.getItem("browser-devtools-dock")).toBe(dock)
  act(() => closeDetached())
  expect(page.result.current.devtoolsOpen).toBe(false)
  act(() => page.result.current.setDevtoolsOpen(true))
  expect(page.result.current.dock).toBe(dock)
  act(() => page.result.current.setDevtoolsOpen(false))
  act(() => page.result.current.inspectPage({ x: 120, y: 80 }))
  expect(page.result.current.devtoolsOpen).toBe(true)
  expect(page.result.current.dock).toBe(dock)
  expect(localStorage.getItem("browser-devtools-dock")).toBe(dock)
  page.unmount()

  const restored = renderHook(() => useBrowserPage(false))
  expect(restored.result.current.dock).toBe(dock)
  act(() => restored.result.current.inspectPage({ x: 25, y: 40 }))
  expect(restored.result.current.devtoolsOpen).toBe(true)
  expect(restored.result.current.dock).toBe(dock)
})

it("handles toolbar and find menu actions only while the browser is visible", () => {
  Object.assign(window.electronAPI, { onBrowserFind: () => () => {} })
  const page = renderHook(({ visible }) => useBrowserPage(visible), { initialProps: { visible: true } })
  act(() => window.dispatchEvent(new Event("vessel-browser-toggle-toolbar")))
  expect(page.result.current.toolbarCollapsed).toBe(true)
  act(() => window.dispatchEvent(new Event("vessel-browser-open-find")))
  expect(page.result.current.findOpen).toBe(true)
  page.rerender({ visible: false })
  act(() => window.dispatchEvent(new Event("vessel-browser-toggle-toolbar")))
  expect(page.result.current.toolbarCollapsed).toBe(true)
  page.rerender({ visible: true })
  const publish = vi.fn()
  window.addEventListener("vessel-browser-chrome-state", publish)
  try {
    act(() => window.dispatchEvent(new Event("vessel-browser-request-chrome-state")))
    expect(publish.mock.calls[0][0].detail).toEqual({ toolbarCollapsed: true, browserFullscreen: false })
  } finally { window.removeEventListener("vessel-browser-chrome-state", publish) }
})

it.each(["left", "right", "bottom"])("keeps %s attached during closing and cancels closure when reopened", (dock) => {
  vi.useFakeTimers()
  vi.stubGlobal("matchMedia", () => ({ matches: false }))
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
  Object.assign(window.electronAPI, { onBrowserFind: () => () => {} })
  const page = renderHook(() => useBrowserPage(true))
  try {
    const element = document.createElement("div")
    element.getBoundingClientRect = () => ({ x: 0, y: 0, width: 400, height: 300 } as DOMRect)
    Object.assign(page.result.current.devtoolsHost, { current: element })
    page.result.current.views.current.set(page.result.current.tab.id, Object.assign(document.createElement("div"), { getWebContentsId: () => 7 }) as unknown as Electron.WebviewTag)
    act(() => { page.result.current.setDock(dock); page.result.current.setDevtoolsOpen(true) })
    const sync = vi.mocked(window.electronAPI.setBrowserDevtools)
    sync.mockClear()
    act(() => page.result.current.setDevtoolsOpen(false))
    act(() => vi.advanceTimersByTime(100))
    expect(sync.mock.calls.some(args => args[0] === null)).toBe(false)
    act(() => page.result.current.setDevtoolsOpen(true))
    sync.mockClear()
    act(() => vi.advanceTimersByTime(400))
    expect(sync.mock.calls.some(args => args[0] === null)).toBe(false)
    act(() => page.result.current.setDevtoolsOpen(false))
    act(() => vi.advanceTimersByTime(260))
    expect(sync).toHaveBeenLastCalledWith(null)
  } finally {
    page.unmount()
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
