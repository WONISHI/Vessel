import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { BrowserQuickControls } from "@/pages/browser/components/browser-page/browser-quick-controls"
import { useBrowserPage } from "@/pages/browser/components/browser-page/hooks/use-browser-page"
import { BROWSER_ACTIVE_TAB_KEY, BROWSER_TABS_KEY, newTab } from "@/pages/browser/components/index-shared"
import { markGuestReady } from "@/pages/browser/guest-lifecycle"
import { ActivitySurfaceContext } from "@/features/activity-dock/context"
import { focusActivity } from "@/features/activity-dock/state"
import { useActivityBarCollapsed } from "@/features/activity-bar/collapse"
import { useStatusBarVisible } from "@/features/status-bar/visibility"
import { PageToolsMenu } from "@/components/layout/page-tools-menu"
import { MemoryRouter } from "react-router-dom"
import { TopSearch } from "@/components/layout/top-search"

vi.mock("@vessel/react-router", () => ({ useRouter: () => ({ push: vi.fn() }) }))

const first = { ...newTab(), id: "first", url: "https://first.test/", title: "第一个网页", back: true, forward: true, faviconColor: "#4792f1" }
const second = { ...newTab(), id: "second", url: "https://second.test/", title: "第二个网页", faviconColor: "#7a40dd" }
let nativeShortcut: (() => void) | undefined
let nativeFullscreen: (() => void) | undefined

beforeEach(() => {
  vi.stubGlobal("electronAPI", {
    localState: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
    syncBrowserBookmarks: vi.fn(async () => {}),
    setBrowserDevtools: vi.fn(async () => {}),
    reloadBrowserTab: vi.fn(async () => {}),
    setBrowserQuickControlsEnabled: vi.fn(async () => {}),
    onBrowserQuickControls: (callback: () => void) => {
      nativeShortcut = callback
      return () => { nativeShortcut = undefined }
    },
    onPageFullscreenShortcut: (callback: () => void) => {
      nativeFullscreen = callback
      return () => { if (nativeFullscreen === callback) nativeFullscreen = undefined }
    },
    onBrowserNewTab: () => () => {},
    onBrowserDevtoolsClosed: () => () => {},
    onBrowserFind: () => () => {}
  })
})
afterEach(() => { cleanup(); nativeShortcut = undefined; nativeFullscreen = undefined; vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear() })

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

it("opens and focuses quick controls with fullscreen Shift Space, refocusing without clearing a draft", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Harness() {
    b = useBrowserPage(true)
    return <><TopSearch />{b.quickControlsOpen && <BrowserQuickControls b={b} />}</>
  }
  render(<MemoryRouter initialEntries={["/browser"]}><Harness /></MemoryRouter>)
  act(() => b.setBrowserFullscreen(true))
  expect(screen.queryByRole("button", { name: "搜索浏览器标签" })).toBeNull()
  fireEvent.keyDown(window, { key: " ", code: "Space", shiftKey: true })
  const field = screen.getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
  expect(document.activeElement).toBe(field)
  expect(screen.queryByLabelText("标签名称或网址")).toBeNull()
  fireEvent.change(field, { target: { value: "保留的搜索草稿" } })
  const tabs = screen.getByRole("button", { name: "查看标签页" })
  act(() => tabs.focus())
  fireEvent.keyDown(tabs, { key: " ", code: "Space", shiftKey: true })
  expect(document.activeElement).toBe(field)
  expect(field.value).toBe("保留的搜索草稿")
  expect(b.browserFullscreen).toBe(true)
})

it("keeps the first opening through a delayed page/menu focus handoff, while outside clicks and Escape still dismiss", async () => {
  function Harness() {
    const b = useBrowserPage(true)
    return <><button type="button">网页或菜单的原焦点</button>{b.quickControlsOpen && <BrowserQuickControls b={b} />}</>
  }
  render(<Harness />)
  const previous = screen.getByRole("button", { name: "网页或菜单的原焦点" })
  act(() => previous.focus())
  dispatch("vessel-browser-open-quick-controls")
  const firstOpening = screen.getByRole("dialog", { name: "浏览器快捷操作" })
  expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(document.activeElement)
  // Electron's host/guest focus transfer and closing menu FocusScopes can arrive after autofocus.
  // That focus notification alone is not a request to dismiss the palette.
  act(() => previous.focus())
  await waitFor(() => expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(firstOpening))
  fireEvent.keyDown(firstOpening, { key: "Escape" })
  expect(screen.queryByRole("dialog")).toBeNull()
  dispatch("vessel-browser-open-quick-controls")
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBeTruthy()
  // DismissableLayer installs the document pointer listener on the next task.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  fireEvent(previous, new MouseEvent("pointerdown", { bubbles: true, button: 0 }))
  fireEvent.click(previous)
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

it("opens from page tools on the first selection and survives the menu's close autofocus lifecycle", async () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Harness() {
    b = useBrowserPage(true)
    return <><PageToolsMenu browser />{b.quickControlsOpen && <BrowserQuickControls b={b} />}</>
  }
  render(<MemoryRouter initialEntries={["/browser"]}><Harness /></MemoryRouter>)
  act(() => b.setToolbarCollapsed(true))
  for (let attempt = 0; attempt < 2; attempt++) {
    fireEvent.keyDown(screen.getByRole("button", { name: "页面工具" }), { key: "Enter" })
    fireEvent.click(screen.getByRole("menuitem", { name: /快捷操作/ }))
    const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
    // FocusScope's unmount autofocus runs on a later task; it must not dismiss the new palette.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
    expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(document.activeElement)
    fireEvent.click(screen.getByRole("button", { name: "关闭快捷操作" }))
    expect(screen.queryByRole("dialog")).toBeNull()
  }
})

it("hides activity/status chrome even when entering fullscreen after collapsing search, and releases it off-page", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Harness({ visible }: { visible: boolean }) {
    b = useBrowserPage(visible)
    return <output aria-label="浏览器布局">{`${useActivityBarCollapsed()}:${useStatusBarVisible()}`}</output>
  }
  const view = render(<Harness visible />)
  expect(screen.getByLabelText("浏览器布局").textContent).toBe("false:true")
  dispatch("vessel-browser-toggle-toolbar")
  expect(b.toolbarCollapsed).toBe(true)
  expect(screen.getByLabelText("浏览器布局").textContent).toBe("false:true")
  dispatch("vessel-browser-toggle-fullscreen")
  expect(b.browserFullscreen).toBe(true)
  expect(screen.getByLabelText("浏览器布局").textContent).toBe("true:false")
  view.rerender(<Harness visible={false} />)
  expect(screen.getByLabelText("浏览器布局").textContent).toBe("false:true")
  view.rerender(<Harness visible />)
  expect(screen.getByLabelText("浏览器布局").textContent).toBe("true:false")
  dispatch("vessel-browser-toggle-fullscreen")
  expect(screen.getByLabelText("浏览器布局").textContent).toBe("false:true")
  expect(b.toolbarCollapsed).toBe(true)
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

it("toggles fullscreen with Ctrl F11 in the focused browser, including native guest input", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser({ visible }: { visible: boolean }) { b = useBrowserPage(visible); return null }
  const tree = (visible: boolean) => <ActivitySurfaceContext.Provider value="browser"><Browser visible={visible} /></ActivitySurfaceContext.Provider>
  const view = render(tree(true))
  const press = (options = {}) => fireEvent.keyDown(window, { key: "F11", ctrlKey: true, ...options })
  act(() => focusActivity("resources"))
  expect(press()).toBe(true)
  act(() => nativeFullscreen?.())
  expect(b.browserFullscreen).toBe(false)
  act(() => focusActivity("browser"))
  expect(press()).toBe(false)
  expect(b.browserFullscreen).toBe(true)
  press({ repeat: true })
  for (const options of [{ ctrlKey: false }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) expect(press(options)).toBe(true)
  expect(b.browserFullscreen).toBe(true)
  act(() => nativeFullscreen?.())
  expect(b.browserFullscreen).toBe(false)
  view.rerender(tree(false))
  expect(nativeFullscreen).toBeUndefined()
  expect(press()).toBe(true)
  expect(b.browserFullscreen).toBe(false)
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
