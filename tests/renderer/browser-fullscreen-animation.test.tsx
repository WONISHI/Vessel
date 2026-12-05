import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { BrowserPage } from "@/pages/browser/components/browser-page"

const state = vi.hoisted(() => ({ fullscreen: false, dock: "bottom", split: undefined as any, setConsoleHeight: vi.fn(), setConsoleWidth: vi.fn() }))
vi.mock("@/pages/browser/components/browser-page/hooks/use-browser-page", () => ({ useBrowserPage: () => ({
  toolbarCollapsed: true, browserFullscreen: state.fullscreen, bookmarks: [], tabs: [], allTabs: [],
  views: { current: new Map() }, tab: { id: "kept", url: "https://example.test", zoom: 1 }, dock: state.dock,
  consoleHeight: 300, consoleWidth: 440, setConsoleHeight: state.setConsoleHeight, setConsoleWidth: state.setConsoleWidth
}) }))
vi.mock("@/components/layout/index", () => ({ default: ({ children }: any) => children }))
vi.mock("@/components/layout/activity-bar/index", () => ({ default: () => null }))
vi.mock("@/components/ui/resizable-split", () => ({ ResizableSplit: (props: any) => { state.split = props; return props.children } }))
vi.mock("@/pages/browser/components/browser-page/browser-tabs", () => ({ BrowserTabs: () => <input aria-label="保留的标签栏" defaultValue="标签分组" /> }))
vi.mock("@/pages/browser/components/browser-page/browser-toolbar", () => ({ BrowserToolbar: () => <input aria-label="保留的搜索栏" /> }))
vi.mock("@/pages/browser/components/bookmark-bar", () => ({ BookmarkBar: () => null }))
vi.mock("@/pages/browser/components/browser-page/browser-context-menu", () => ({ BrowserContextMenu: () => null }))
vi.mock("@/pages/browser/components/browser-page/navigation-notice", () => ({ NavigationNotice: () => null }))
vi.mock("@/pages/browser/components/browser-page/browser-guest-views", () => ({ BrowserGuestViews: () => <div data-testid="当前网页实例" /> }))
vi.mock("@/pages/browser/components/browser-page/browser-status-left", () => ({ BrowserStatusLeft: () => null }))
vi.mock("@/pages/browser/components/tools", () => ({ DeviceToolbar: () => null }))

afterEach(() => { cleanup(); state.fullscreen = false; state.dock = "bottom"; state.split = undefined; localStorage.removeItem("browser-console-height") })

it("uses the saved console height and persists top-dock height changes", () => {
  state.dock = "top"
  render(<BrowserPage standalone />)
  expect(state.split).toMatchObject({ side: "top", size: 300, min: 180, max: window.innerHeight * 0.7, label: "调整控制台高度" })
  state.split.onResize(360)
  expect(state.setConsoleHeight).toHaveBeenCalledExactlyOnceWith(360)
  expect(state.setConsoleWidth).not.toHaveBeenCalled()
  expect(localStorage.getItem("browser-console-height")).toBe("360")
})

it("keeps tabs and the guest mounted through fullscreen after search was already collapsed", () => {
  const view = render(<BrowserPage />)
  const tabs = screen.getByRole("textbox", { name: "保留的标签栏" })
  const guest = screen.getByTestId("当前网页实例")
  fireEvent.change(tabs, { target: { value: "保留分组状态" } })
  const row = tabs.closest(".browser-tabs-collapse")!
  expect(row.getAttribute("data-collapsed")).toBe("false")
  const toolbar = screen.getByLabelText("保留的搜索栏").closest(".browser-toolbar-collapse")!
  expect(toolbar.getAttribute("data-collapsed")).toBe("true")
  state.fullscreen = true
  view.rerender(<BrowserPage />)
  expect(row.getAttribute("data-collapsed")).toBe("true")
  expect(row.hasAttribute("inert")).toBe(true)
  expect(screen.queryByRole("textbox", { name: "保留的标签栏" })).toBeNull()
  expect(screen.getByTestId("当前网页实例")).toBe(guest)
  state.fullscreen = false
  view.rerender(<BrowserPage />)
  expect(screen.getByRole("textbox", { name: "保留的标签栏" })).toBe(tabs)
  expect(tabs).toHaveProperty("value", "保留分组状态")
  expect(toolbar.getAttribute("data-collapsed")).toBe("true")
  expect(screen.getByTestId("当前网页实例")).toBe(guest)
})
