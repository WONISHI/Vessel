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
import { createElementPickerScript } from "@/pages/browser/element-picker"
import { BrowserTabs } from "@/pages/browser/components/browser-page/browser-tabs"
import { usePageFullscreenActive } from "@/features/layout/page-fullscreen"
import { attachResourceBrowser, detachResourceBrowser, getResourceBrowser, setResourceContent } from "@/features/resource-browser/state"

const navigation = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("@vessel/react-router", () => ({ useRouter: () => navigation }))

const first = { ...newTab(), id: "first", url: "https://first.test/", title: "第一个网页", back: true, forward: true, faviconColor: "#4792f1" }
const second = { ...newTab(), id: "second", url: "https://second.test/", title: "第二个网页", faviconColor: "#7a40dd" }
let nativeShortcut: (() => void) | undefined
let nativeFullscreen: (() => void) | undefined
let nativeTabShortcut: ((direction: -1 | 1) => void) | undefined

beforeEach(() => {
  navigation.push.mockReset()
  vi.stubGlobal("electronAPI", {
    localState: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
    createBrowserPrivateSession: vi.fn(async () => "quick-controls-private"),
    closeBrowserPrivateSession: vi.fn(async () => {}),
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
    onBrowserTabShortcut: (callback: (direction: -1 | 1) => void) => {
      nativeTabShortcut = callback
      return () => { if (nativeTabShortcut === callback) nativeTabShortcut = undefined }
    },
    onBrowserNewTab: () => () => {},
    onBrowserDevtoolsClosed: () => () => {},
    onBrowserFind: () => () => {}
  })
})
afterEach(() => { cleanup(); detachResourceBrowser(); setResourceContent(null, null); focusActivity(undefined); nativeShortcut = undefined; nativeFullscreen = undefined; nativeTabShortcut = undefined; vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear() })

const shortcut = (options = {}) => fireEvent.keyDown(window, { key: " ", code: "Space", ctrlKey: true, ...options })
const dispatch = (name: string) => act(() => window.dispatchEvent(new Event(name)))

it("keeps the toolbar open through repeated shortcuts, new tabs and toolbar expansion", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return b.quickControlsOpen && <BrowserQuickControls b={b} /> }
  render(<Browser />)
  act(() => b.setToolbarCollapsed(true))
  shortcut()
  const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
  shortcut()
  act(() => nativeShortcut?.())
  expect(screen.getByRole("dialog")).toBe(popup)
  fireEvent.click(screen.getByRole("button", { name: "查看标签页" }))
  fireEvent.click(screen.getByRole("button", { name: "新增标签页" }))
  expect(screen.getByRole("dialog")).toBe(popup)
  fireEvent.click(screen.getByRole("button", { name: "展开搜索栏" }))
  expect(b.toolbarCollapsed).toBe(false)
  expect(screen.getByRole("dialog")).toBe(popup)
  fireEvent.click(screen.getByRole("button", { name: "关闭快捷操作" }))
  expect(screen.queryByRole("dialog")).toBeNull()
})

it("dismisses the tab list outside its bounds, including the embedded-page click layer", async () => {
  function Browser() {
    const b = useBrowserPage(true)
    return b.quickControlsOpen && <BrowserQuickControls b={b} />
  }
  render(<Browser />)
  dispatch("vessel-browser-open-quick-controls")
  const toggle = screen.getByRole("button", { name: "查看标签页" })
  fireEvent.click(toggle)
  const list = screen.getByRole("region", { name: "已打开的标签页" })
  fireEvent.pointerDown(list)
  expect(screen.getByRole("region", { name: "已打开的标签页" })).toBe(list)
  fireEvent.pointerDown(screen.getByRole("textbox", { name: "搜索或输入网址" }))
  expect(screen.getByRole("region", { name: "已打开的标签页" })).toBe(list)
  fireEvent.click(toggle)
  expect(screen.queryByRole("region", { name: "已打开的标签页" })).toBeNull()
  fireEvent.click(toggle)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  fireEvent.pointerDown(document.querySelector("[data-browser-quick-controls-dismiss]")!)
  expect(screen.queryByRole("region", { name: "已打开的标签页" })).toBeNull()
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBeTruthy()
  expect(document.querySelector("[data-browser-quick-controls-dismiss]")).toBeNull()
})

it("shows the resolved site logo unless the address is focused with the tab popup open", async () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return b.quickControlsOpen && <BrowserQuickControls b={b} /> }
  render(<Browser />)
  const firstIcon = "https://first.test/brand.svg", secondIcon = "https://second.test/logo.png"
  act(() => { b.setTabs([{ ...first, favicon: firstIcon }, { ...second, favicon: secondIcon }]); b.setActive(first.id) })
  dispatch("vessel-browser-open-quick-controls")
  const icon = document.querySelector(".browser-quick-controls-site-icon")!
  const image = icon.querySelector("img")!
  const field = screen.getByRole("textbox", { name: "搜索或输入网址" })
  const toggle = screen.getByRole("button", { name: "查看标签页" })
  expect(image.getAttribute("src")).toBe(firstIcon)
  fireEvent.load(image)
  expect(icon.querySelector(".lucide-search")).toBeNull()

  fireEvent.pointerDown(field)
  expect(screen.getByRole("region", { name: "已打开的标签页" })).toBeTruthy()
  expect(icon.querySelector(".lucide-search")).not.toBeNull()
  fireEvent.click(toggle)
  expect(icon.querySelector(".lucide-search")).toBeNull()
  expect(icon.querySelector("img")).toBe(image)
  expect(image.classList.contains("invisible")).toBe(false)

  fireEvent.click(toggle)
  act(() => toggle.focus())
  expect(screen.getByRole("region", { name: "已打开的标签页" })).toBeTruthy()
  expect(icon.querySelector(".lucide-search")).toBeNull()
  act(() => field.focus())
  expect(icon.querySelector(".lucide-search")).not.toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /第二个网页/ }))
  await waitFor(() => expect(screen.queryByRole("region", { name: "已打开的标签页" })).toBeNull())
  expect(icon.querySelector(".lucide-search")).toBeNull()
  expect(icon.querySelector("img")?.getAttribute("src")).toBe(secondIcon)
})

it("keeps an existing incognito window pinned below the scrolling tabs and supports switching both ways", async () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return b.quickControlsOpen && <BrowserQuickControls b={b} /> }
  render(<Browser />)
  act(() => { b.setTabs([first, second]); b.setActive(first.id) })
  dispatch("vessel-browser-open-quick-controls")
  fireEvent.click(screen.getByRole("button", { name: "查看标签页" }))
  expect(screen.queryByRole("button", { name: "无痕浏览器", exact: true })).toBeNull()

  await act(() => b.enterIncognito())
  const secret = { ...newTab(), url: "https://private.test/", title: "无痕网页" }
  act(() => b.setTabs([secret]))
  await act(async () => b.switchUserWindow())
  expect(b.incognito).toBe(false)
  const privateWindow = b.privateWindow
  const region = screen.getByRole("region", { name: "已打开的标签页" })
  const footer = within(region).getByRole("group", { name: "浏览器窗口" })
  const entry = within(footer).getByRole("button", { name: "无痕浏览器", exact: true })
  expect(footer.closest("[data-radix-scroll-area-viewport]")).toBeNull()
  expect(region.lastElementChild).toBe(footer)
  expect(entry.textContent).toContain("1 个标签")
  expect(within(region).queryByText("无痕网页")).toBeNull()
  expect(within(region).getByText("第一个网页")).toBeTruthy()

  fireEvent.click(entry)
  await waitFor(() => expect(b.incognito).toBe(true))
  expect(b.privateWindow).toBe(privateWindow)
  expect(window.electronAPI.createBrowserPrivateSession).toHaveBeenCalledOnce()
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole("region", { name: "已打开的标签页" })).toBeNull())

  fireEvent.click(screen.getByRole("button", { name: "查看标签页" }))
  expect(screen.getByText("已打开的无痕标签页")).toBeTruthy()
  expect(screen.getByRole("button", { name: "无痕浏览器", exact: true }).getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(screen.getByRole("button", { name: "返回普通浏览器" }))
  await waitFor(() => expect(b.incognito).toBe(false))
  expect(b.tabs.map(tab => tab.id)).toEqual([first.id, second.id])
  fireEvent.click(screen.getByRole("button", { name: "查看标签页" }))
  await act(() => b.closeIncognito())
  expect(screen.queryByRole("group", { name: "浏览器窗口" })).toBeNull()
})

it("switches tabs with the floating controls while retaining search, waking frozen tabs and stopping at the ends", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return b.quickControlsOpen && <BrowserQuickControls b={b} /> }
  render(<Browser />)
  const blank = { ...newTab(), id: "blank" }
  act(() => {
    b.setTabs([{ ...second, frozen: true }, blank, { ...first, pinned: true }])
    b.setActive(first.id)
    b.setBrowserFullscreen(true)
  })
  dispatch("vessel-browser-open-quick-controls")
  const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
  const field = within(popup).getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
  const buttons = within(within(popup).getByRole("group", { name: "标签页切换" }))
  const previous = buttons.getByRole("button", { name: "上一个标签页" })
  const next = buttons.getByRole("button", { name: "下一个标签页" })
  expect(previous).toHaveProperty("disabled", true)
  expect(next).toHaveProperty("disabled", false)
  fireEvent.change(field, { target: { value: "unsubmitted draft" } })
  fireEvent.click(next)
  expect(b.tab.id).toBe(second.id)
  expect(b.tab.frozen).toBe(false)
  expect(field.value).toBe(second.url)
  expect(document.activeElement).toBe(field)
  expect(previous).toHaveProperty("disabled", false)
  fireEvent.click(next)
  expect(b.tab.id).toBe(blank.id)
  expect(field.value).toBe("")
  expect(next).toHaveProperty("disabled", true)
  fireEvent.click(next)
  expect(b.tab.id).toBe(blank.id)
  fireEvent.click(previous)
  expect(b.tab.id).toBe(second.id)
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
  expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(field)
  expect(b.browserFullscreen).toBe(true)
  expect(b.quickControlsOpen).toBe(true)
})

it("disables both floating tab buttons for a single tab without clearing its address draft", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return b.quickControlsOpen && <BrowserQuickControls b={b} /> }
  render(<Browser />)
  act(() => { b.setTabs([first]); b.setActive(first.id) })
  dispatch("vessel-browser-open-quick-controls")
  const field = screen.getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
  fireEvent.change(field, { target: { value: "keep draft" } })
  for (const label of ["上一个标签页", "下一个标签页"]) {
    const button = screen.getByRole("button", { name: label })
    expect(button).toHaveProperty("disabled", true)
    fireEvent.click(button)
  }
  expect(field.value).toBe("keep draft")
  expect(b.tab.id).toBe(first.id)
  expect(b.quickControlsOpen).toBe(true)
})

it.each(["ctrlKey", "metaKey"])("switches adjacent tabs with %s arrows in pinned order, including blank tabs, without wrapping", modifier => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return null }
  render(<Browser />)
  const blank = { ...newTab(), id: "blank" }
  act(() => { b.setTabs([second, blank, { ...first, pinned: true }]); b.setActive(first.id); b.setInput("old draft") })
  const press = (key: string, options = {}) => fireEvent.keyDown(window, { key, [modifier]: true, ...options })
  expect(press("ArrowLeft")).toBe(false)
  expect(b.tab.id).toBe(first.id)
  for (const options of [{ altKey: true }, { shiftKey: true }, { isComposing: true }, { repeat: true }]) press("ArrowRight", options)
  expect(b.tab.id).toBe(first.id)
  expect(press("ArrowRight")).toBe(false)
  expect(b.tab.id).toBe(second.id)
  expect(b.input).toBeNull()
  press("ArrowRight")
  expect(b.tab.id).toBe(blank.id)
  press("ArrowRight")
  expect(b.tab.id).toBe(blank.id)
  press("ArrowLeft")
  expect(b.tab.id).toBe(second.id)
})

it("handles rapid native tab switches, wakes frozen tabs and keeps the existing search input open", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser() { b = useBrowserPage(true); return b.quickControlsOpen && <BrowserQuickControls b={b} /> }
  render(<Browser />)
  const third = { ...newTab(), id: "third", title: "冷冻网页", url: "https://third.test/", frozen: true }
  act(() => { b.setTabs([first, second, third]); b.setActive(first.id); b.setBrowserFullscreen(true) })
  dispatch("vessel-browser-open-quick-controls")
  const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
  const field = screen.getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
  const native = nativeTabShortcut!
  act(() => { native(1); native(1) })
  expect(b.tab.id).toBe(third.id)
  expect(b.tab.frozen).toBe(false)
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
  expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(field)
  expect(field.value).toBe(third.url)
  expect(document.activeElement).toBe(field)
  fireEvent.keyDown(field, { key: "ArrowLeft", metaKey: true })
  expect(b.tab.id).toBe(second.id)
  expect(b.quickControlsOpen).toBe(true)
})

it("leaves cached or unfocused browser tabs alone and disables native shortcuts while off-page", () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Browser({ visible }: { visible: boolean }) { b = useBrowserPage(visible); return null }
  const tree = (visible: boolean) => <ActivitySurfaceContext.Provider value="browser"><Browser visible={visible} /></ActivitySurfaceContext.Provider>
  const view = render(tree(true))
  act(() => { focusActivity("browser"); b.setTabs([first, second]); b.setActive(first.id) })
  const native = nativeTabShortcut!
  act(() => focusActivity("resources"))
  expect(fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true })).toBe(true)
  act(() => native(1))
  expect(b.tab.id).toBe(first.id)
  expect(nativeTabShortcut).toBeUndefined()
  act(() => focusActivity("browser"))
  expect(nativeTabShortcut).toBeTypeOf("function")
  view.rerender(tree(false))
  expect(nativeTabShortcut).toBeUndefined()
  fireEvent.keyDown(window, { key: "ArrowRight", metaKey: true })
  expect(b.tab.id).toBe(first.id)
  act(() => focusActivity(undefined))
})

it("retains the same palette and input while switching from its tab list, external selection and the browser tab strip", async () => {
  let b!: ReturnType<typeof useBrowserPage>
  function Harness() {
    b = useBrowserPage(true)
    return <><TopSearch /><BrowserTabs b={b} />{b.quickControlsOpen && <BrowserQuickControls b={b} />}</>
  }
  render(<MemoryRouter initialEntries={["/browser"]}><Harness /></MemoryRouter>)
  act(() => { b.setTabs([first, second]); b.setActive(first.id) })
  dispatch("vessel-browser-open-quick-controls")
  const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
  const field = within(popup).getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
  fireEvent.change(field, { target: { value: "old unsent draft" } })
  fireEvent.click(within(popup).getByRole("button", { name: "查看标签页" }))
  fireEvent.click(within(popup).getByRole("button", { name: /第二个网页/ }))
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
  expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(field)
  expect(field.value).toBe(second.url)
  expect(document.activeElement).toBe(field)
  expect(screen.queryByRole("region", { name: "已打开的标签页" })).toBeNull()
  fireEvent.click(within(popup).getByRole("button", { name: "查看标签页" }))
  fireEvent.click(within(popup).getByRole("button", { name: /第二个网页/ }))
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
  expect(document.activeElement).toBe(field)
  expect(field.value).toBe(second.url)
  act(() => b.setActive(first.id))
  expect(field.value).toBe(first.url)
  expect(field.value).not.toBe("old unsent draft")
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  const tabButton = [...document.querySelectorAll<HTMLButtonElement>(".browser-tab-select")].find(button => button.textContent?.includes("第二个网页"))!
  fireEvent(tabButton, new MouseEvent("pointerdown", { bubbles: true, button: 0 }))
  fireEvent.click(tabButton)
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
  expect(field.value).toBe(second.url)
  const previous = within(document.querySelector<HTMLElement>(".vessel-main-titlebar")!).getByRole("button", { name: "上一个标签页" })
  fireEvent(previous, new MouseEvent("pointerdown", { bubbles: true, button: 0 }))
  fireEvent.click(previous)
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
  expect(field.value).toBe(first.url)
})

it("starts the existing element inspector while keeping quick controls open", async () => {
  const executeJavaScript = vi.fn(async () => {})
  const backgroundScript = vi.fn(async () => {})
  const guest = Object.assign(document.createElement("webview"), { executeJavaScript }) as Electron.WebviewTag
  const background = Object.assign(document.createElement("webview"), { executeJavaScript: backgroundScript }) as Electron.WebviewTag
  document.body.append(guest, background)
  markGuestReady(guest, true)
  markGuestReady(background, true)
  let b!: ReturnType<typeof useBrowserPage>
  function Harness() {
    b = useBrowserPage(true)
    return b.quickControlsOpen && <BrowserQuickControls b={b} />
  }
  try {
    render(<Harness />)
    act(() => { b.setTabs([first, second]); b.setActive(first.id); b.setBrowserFullscreen(true) })
    b.views.current.set(first.id, guest)
    b.views.current.set(second.id, background)
    dispatch("vessel-browser-open-quick-controls")
    fireEvent.click(screen.getByRole("button", { name: "查看元素信息" }))
    await waitFor(() => expect(executeJavaScript).toHaveBeenCalledOnce())
    expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBeTruthy()
    expect(executeJavaScript).toHaveBeenCalledExactlyOnceWith(createElementPickerScript(first.faviconColor))
    expect(backgroundScript).not.toHaveBeenCalled()
    expect(b.browserFullscreen).toBe(true)
    expect(b.toolbarCollapsed).toBe(false)
  } finally { guest.remove(); background.remove() }
})

it.each(["collapsed", "fullscreen"])("keeps the address input mounted after visiting a page in %s mode", async mode => {
  const loadURL = vi.fn(async () => {})
  const guest = Object.assign(document.createElement("webview"), { loadURL }) as Electron.WebviewTag
  document.body.append(guest)
  let b!: ReturnType<typeof useBrowserPage>
  function Harness() {
    b = useBrowserPage(true)
    return b.quickControlsOpen && <BrowserQuickControls b={b} />
  }
  try {
    render(<Harness />)
    act(() => {
      b.setTabs([first, second]); b.setActive(first.id)
      if (mode === "fullscreen") b.setBrowserFullscreen(true)
      else b.setToolbarCollapsed(true)
    })
    b.views.current.set(first.id, guest)
    dispatch("vessel-browser-open-quick-controls")
    const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
    const field = screen.getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
    fireEvent.change(field, { target: { value: "updated.test/path" } })
    if (mode === "fullscreen") {
      const button = screen.getByRole("button", { name: "打开地址" })
      act(() => button.focus())
      fireEvent.click(button)
    } else fireEvent.submit(field.closest("form")!)
    expect(loadURL).toHaveBeenCalledExactlyOnceWith("https://updated.test/path")
    expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(popup)
    expect(screen.getByRole("textbox", { name: "搜索或输入网址" })).toBe(field)
    expect(field.value).toBe("https://updated.test/path")
    await waitFor(() => {
      expect(document.activeElement).toBe(field)
      expect(field.selectionStart).toBe(0)
      expect(field.selectionEnd).toBe(field.value.length)
    })
    act(() => b.update(first.id, { url: "https://updated.test/redirected", loading: false }))
    expect(field.value).toBe("https://updated.test/redirected")
    expect(b.quickControlsOpen).toBe(true)
    expect(b.browserFullscreen).toBe(mode === "fullscreen")
    expect(b.toolbarCollapsed).toBe(mode === "collapsed")
  } finally { guest.remove() }
})

it.each(["button", "keyboard", "event"])("restores the current URL on %s refresh without navigating to the address draft", async (trigger) => {
  const loadURL = vi.fn(async () => {})
  const guest = Object.assign(document.createElement("webview"), { loadURL, getWebContentsId: () => 17 }) as Electron.WebviewTag
  const background = Object.assign(document.createElement("webview"), { getWebContentsId: () => 18 }) as Electron.WebviewTag
  document.body.append(guest, background)
  let b!: ReturnType<typeof useBrowserPage>
  function Harness() {
    b = useBrowserPage(true)
    return b.quickControlsOpen && <BrowserQuickControls b={b} />
  }
  try {
    render(<Harness />)
    act(() => { b.setTabs([first, second]); b.setActive(first.id) })
    b.views.current.set(first.id, guest)
    b.views.current.set(second.id, background)
    dispatch("vessel-browser-open-quick-controls")
    const field = screen.getByRole("textbox", { name: "搜索或输入网址" }) as HTMLInputElement
    fireEvent.change(field, { target: { value: "localh" } })
    act(() => b.setInput("toolbar draft"))
    // Reloading a background tab must leave this address draft alone.
    act(() => b.reloadTab(second.id))
    expect(field.value).toBe("localh")
    expect(b.input).toBe("toolbar draft")
    vi.mocked(window.electronAPI.reloadBrowserTab).mockClear()
    if (trigger === "button") fireEvent.click(screen.getByRole("button", { name: "刷新页面" }))
    else if (trigger === "keyboard") fireEvent.keyDown(field, { key: "F5" })
    else dispatch("vessel-browser-refresh")
    expect(field.value).toBe(first.url)
    expect(b.input).toBeNull()
    expect(window.electronAPI.reloadBrowserTab).toHaveBeenCalledExactlyOnceWith(17)
    expect(loadURL).not.toHaveBeenCalled()
    act(() => b.update(first.id, { url: "https://first.test/redirected" }))
    expect(field.value).toBe("https://first.test/redirected")
    fireEvent.change(field, { target: { value: "new draft" } })
    dispatch("vessel-browser-open-quick-controls")
    expect(field.value).toBe("new draft")
  } finally { guest.remove(); background.remove() }
})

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

it("keeps quick controls through focus handoffs, outside clicks and Escape until the close button is clicked", async () => {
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
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(firstOpening)
  dispatch("vessel-browser-open-quick-controls")
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(firstOpening)
  // DismissableLayer installs the document pointer listener on the next task.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  fireEvent(previous, new MouseEvent("pointerdown", { bubbles: true, button: 0 }))
  fireEvent.click(previous)
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBe(firstOpening)
  fireEvent.click(screen.getByRole("button", { name: "关闭快捷操作" }))
  expect(screen.queryByRole("dialog")).toBeNull()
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
    expect(screen.getByRole("dialog")).toBe(popup)
    expect(document.activeElement).toBe(address)
    expect(address.value).toBe("https://updated.test/")

    dispatch("vessel-browser-toggle-fullscreen")
    fireEvent.click(screen.getByRole("button", { name: "查看标签页" }))
    fireEvent.click(screen.getByRole("button", { name: /第二个网页/ }))
    expect(b.tab.id).toBe(second.id)
    expect(b.browserFullscreen).toBe(true)
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(screen.getByRole("dialog").style.getPropertyValue("--browser-site-color")).toBe(second.faviconColor)
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.getByRole("dialog")).toBeTruthy()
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


it("starts an embedded browser in content fullscreen with quick controls, without hiding application chrome", () => {
  let b!: ReturnType<typeof useBrowserPage>
  let globalFullscreen = false
  function Browser({ visible = true, embedded = true }: { visible?: boolean; embedded?: boolean }) {
    b = useBrowserPage(visible, embedded)
    globalFullscreen = usePageFullscreenActive()
    return b.quickControlsOpen && <BrowserQuickControls b={b} bounds={embedded ? { left: 280, top: 40, width: 920, height: 760 } : null} />
  }
  const view = render(<ActivitySurfaceContext.Provider value="browser"><Browser /></ActivitySurfaceContext.Provider>)
  act(() => focusActivity("browser"))
  const popup = screen.getByRole("dialog", { name: "浏览器快捷操作" })
  expect(b.browserFullscreen).toBe(true)
  expect(popup.style.left).toBe("740px")
  expect(popup.style.top).toBe("56px")
  expect(globalFullscreen).toBe(false)
  fireEvent.click(within(popup).getByRole("button", { name: "关闭快捷操作" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  view.rerender(<ActivitySurfaceContext.Provider value="browser"><Browser visible={false} /></ActivitySurfaceContext.Provider>)
  view.rerender(<ActivitySurfaceContext.Provider value="browser"><Browser /></ActivitySurfaceContext.Provider>)
  expect(screen.getByRole("dialog", { name: "浏览器快捷操作" })).toBeTruthy()
  view.rerender(<ActivitySurfaceContext.Provider value="browser"><Browser embedded={false} /></ActivitySurfaceContext.Provider>)
  expect(b.browserFullscreen).toBe(false)
  expect(globalFullscreen).toBe(false)
})

it("replaces fullscreen with exit embedded and returns to the independent browser without changing tabs", async () => {
  const bounds = { left: 280, top: 40, width: 920, height: 760 }
  setResourceContent(document.createElement("div"), bounds)
  attachResourceBrowser()
  let b!: ReturnType<typeof useBrowserPage>
  function Browser({ embedded = true }: { embedded?: boolean }) {
    b = useBrowserPage(true, embedded)
    return b.quickControlsOpen && <BrowserQuickControls b={b} bounds={embedded ? bounds : null} />
  }
  const view = render(<Browser />)
  act(() => { b.setTabs([first, second]); b.setActive(second.id) })
  expect(screen.queryByRole("button", { name: "退出全屏" })).toBeNull()
  expect(screen.queryByRole("button", { name: "展开搜索栏" })).toBeNull()
  expect(screen.getByRole("button", { name: "关闭快捷操作" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "退出内嵌" }))
  await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/browser"))
  expect(getResourceBrowser().attached).toBe(false)
  expect(b.tabs.map(tab => tab.id)).toEqual([first.id, second.id])
  expect(b.tab.id).toBe(second.id)
  view.rerender(<Browser embedded={false} />)
  expect(screen.queryByRole("button", { name: "退出内嵌" })).toBeNull()
  expect(screen.getByRole("button", { name: "展开搜索栏" })).toBeTruthy()
})
