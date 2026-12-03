import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { BrowserQuickControls } from "@/pages/browser/components/browser-page/browser-quick-controls"
import { useBrowserPage } from "@/pages/browser/components/browser-page/hooks/use-browser-page"
import { BROWSER_ACTIVE_TAB_KEY, BROWSER_TABS_KEY, newTab } from "@/pages/browser/components/index-shared"
import { markGuestReady } from "@/pages/browser/guest-lifecycle"
import { ActivitySurfaceContext } from "@/features/activity-dock/context"
import { focusActivity } from "@/features/activity-dock/state"

vi.mock("@vessel/react-router", () => ({ useRouter: () => ({ push: vi.fn() }) }))

const first = { ...newTab(), id: "first", url: "https://first.test/", title: "第一个网页", back: true, forward: true, faviconColor: "#4792f1" }
const second = { ...newTab(), id: "second", url: "https://second.test/", title: "第二个网页", faviconColor: "#7a40dd" }
let nativeShortcut: (() => void) | undefined

beforeEach(() => {
  vi.stubGlobal("electronAPI", {
    syncBrowserBookmarks: vi.fn(async () => {}),
    setBrowserDevtools: vi.fn(async () => {}),
    reloadBrowserTab: vi.fn(async () => {}),
    setBrowserQuickControlsEnabled: vi.fn(async () => {}),
    onBrowserQuickControls: (callback: () => void) => {
      nativeShortcut = callback
      return () => { nativeShortcut = undefined }
    },
    onBrowserNewTab: () => () => {},
    onBrowserDevtoolsClosed: () => () => {},
    onBrowserFind: () => () => {}
  })
})
afterEach(() => { cleanup(); nativeShortcut = undefined; vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear() })

const shortcut = (options = {}) => fireEvent.keyDown(window, { key: " ", code: "Space", ctrlKey: true, ...options })
const dispatch = (name: string) => act(() => window.dispatchEvent(new Event(name)))

it("opens quick controls explicitly without collapsing the toolbar and closes when hidden", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Harness({ visible }: { visible: boolean }) {
    b = useBrowserPage(visible)
    return <>{b.quickControlsOpen && <BrowserQuickControls b={b} />}</>
  }
  const { rerender } = render(<Harness visible />)
  dispatch("vessel-browser-open-quick-controls")
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBeTruthy()
  expect(b.toolbarCollapsed).toBe(false)
  expect(b.browserFullscreen).toBe(false)
  expect(b.quickControlsEnabled).toBe(false)
  expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(document.activeElement)
  rerender(<Harness visible={false} />)
  expect(screen.queryByRole("dialog")).toBeNull()
  dispatch("vessel-browser-open-quick-controls")
  expect(b.quickControlsOpen).toBe(false)
})

it("routes Command-F and refresh only to the focused browser panel", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return null }
  render(<ActivitySurfaceContext.Provider value="browser"><Browser /></ActivitySurfaceContext.Provider>)
  act(() => focusActivity("resources"))
  fireEvent.keyDown(window, { key: "f", metaKey: true })
  expect(b.findOpen).toBe(false)
  act(() => focusActivity("browser"))
  fireEvent.keyDown(window, { key: "f", metaKey: true })
  expect(b.findOpen).toBe(true)
  act(() => { b.setFindOpen(false); focusActivity("resources") })
  fireEvent.keyDown(window, { key: "f", metaKey: true })
  expect(b.findOpen).toBe(false)
})

it("opens a non-modal palette only in compact browser layouts and navigates without expanding the toolbar", () => {
  const goBack = vi.fn(), goForward = vi.fn(), loadURL = vi.fn(async () => {})
  const guest = Object.assign(document.createElement("webview"), { goBack, goForward, loadURL, getWebContentsId: () => 17 }) as Electron.WebviewTag
  document.body.append(guest)
  markGuestReady(guest, true)
  let b!: ReturnType<typeof useBrowserPage>
  function Harness() {
    b = useBrowserPage(true)
    return <>{b.quickControlsEnabled && b.quickControlsOpen && <BrowserQuickControls b={b} />}</>
  }
  localStorage.setItem(BROWSER_TABS_KEY, JSON.stringify([first, second]))
  localStorage.setItem(BROWSER_ACTIVE_TAB_KEY, first.id)
  try {
    render(<Harness />)
    act(() => { b.setTabs([first, second]); b.setActive(first.id) })
    b.views.current.set(first.id, guest)
    expect(shortcut()).toBe(true)
    expect(screen.queryByRole("dialog")).toBeNull()
    dispatch("vessel-browser-toggle-toolbar")
    expect(window.electronAPI.setBrowserQuickControlsEnabled).toHaveBeenLastCalledWith(true)
    shortcut({ metaKey: true })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(shortcut({ key: "Unidentified" })).toBe(false)

    const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
    expect(popup.style.getPropertyValue("--browser-site-color")).toBe(first.faviconColor)
    expect(popup.style.getPropertyValue("--browser-site-foreground")).toBe("#fff")
    expect(popup.getAttribute("aria-modal")).toBeNull()
    expect(popup.parentElement?.querySelector('[data-state="open"]:not([role="dialog"])')).toBeNull()
    const controls = within(popup)
    const address = controls.getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
    expect(address.value).toBe(first.url)
    expect(document.activeElement).toBe(address)
    fireEvent.click(controls.getByRole("button", { name: "后退" }))
    fireEvent.click(controls.getByRole("button", { name: "前进" }))
    fireEvent.click(controls.getByRole("button", { name: "刷新页面" }))
    expect(goBack).toHaveBeenCalledOnce()
    expect(goForward).toHaveBeenCalledOnce()
    expect(window.electronAPI.reloadBrowserTab).toHaveBeenCalledExactlyOnceWith(17)
    fireEvent.change(address, { target: { value: "https://updated.test/" } })
    fireEvent.click(controls.getByRole("button", { name: "打开地址" }))
    expect(loadURL).toHaveBeenCalledExactlyOnceWith("https://updated.test/")
    expect(b.toolbarCollapsed).toBe(true)
    expect(screen.queryByRole("dialog")).toBeNull()

    dispatch("vessel-browser-toggle-fullscreen")
    act(() => nativeShortcut?.())
    fireEvent.click(screen.getByRole("button", { name: "查看标签页" }))
    fireEvent.click(screen.getByRole("button", { name: /第二个网页/ }))
    expect(b.tab.id).toBe(second.id)
    expect(b.browserFullscreen).toBe(true)
    expect(screen.queryByRole("dialog")).toBeNull()
    shortcut()
    expect(screen.getByRole("dialog").style.getPropertyValue("--browser-site-color")).toBe(second.faviconColor)
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(b.browserFullscreen).toBe(true)
    shortcut()
    fireEvent.click(screen.getByRole("button", { name: "退出全屏" }))
    expect(b.browserFullscreen).toBe(false)
    expect(b.toolbarCollapsed).toBe(true)
    dispatch("vessel-browser-toggle-toolbar")
    expect(window.electronAPI.setBrowserQuickControlsEnabled).toHaveBeenLastCalledWith(false)
    expect(nativeShortcut).toBeUndefined()
  } finally {
    guest.remove()
  }
})
