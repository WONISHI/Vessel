import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createElement, useEffect } from "react"
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ActivityDockLayout } from "@/features/activity-dock/layout"
import { ActivitySurface } from "@/features/activity-dock/surface"
import { ResourceBrowserContent, LAYER_HOVER_DELAY, LAYER_BOOKMARK_HIDE_DELAY } from "@/features/resource-browser/content"
import { attachResourceBrowser, detachResourceBrowser, finishResourceLayerMotion, getResourceBrowser, LAYER_MOTION_DURATION, LAYER_RAISE_DELAY, LAYER_PREPARE_TIMEOUT, resourceBrowserDragProps, setResourceContent, showResourceLayer } from "@/features/resource-browser/state"
import { BrowserKeepAlive } from "@/pages/browser/components/keep-alive"
import { focusActivity, getActivityDockState } from "@/features/activity-dock/state"
import { registerPageTransitionSurface } from "@/lib/page-transition-surfaces"
import { ActivityMenu } from "@/components/layout/activity-menu"
import { openInAppBrowser } from "@/lib/app-browser"

const guest = vi.hoisted(() => ({ mounts: 0, unmounts: 0, detached: 0 }))
const tag = "resource-browser-test-guest"
vi.mock("@/components/ui/route-loading", () => ({ RouteLoading: () => <span>加载中</span> }))
vi.mock("@/pages/browser/index", () => ({ default: function Browser({ visible, embedded }: { visible: boolean; embedded: boolean }) {
  useEffect(() => { guest.mounts++; return () => { guest.unmounts++ } }, [])
  return <div data-testid="browser" data-embedded={embedded} data-visible={visible}><input aria-label="网页草稿" defaultValue="draft" />{createElement("resource-browser-test-guest")}</div>
} }))

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })))
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
  vi.stubGlobal("electronAPI", { listBrowserExtensions: vi.fn(async () => []) })
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return (this.hasAttribute("data-resource-browser-content") ? { left: 280, top: 40, width: 920, height: 760, right: 1200, bottom: 800 } : { left: 0, top: 40, width: 1200, height: 760, right: 1200, bottom: 800 }) as DOMRect
  })
  if (!customElements.get(tag)) customElements.define(tag, class extends HTMLElement { disconnectedCallback() { guest.detached++ } })
  guest.mounts = guest.unmounts = guest.detached = 0
})
afterEach(() => { cleanup(); detachResourceBrowser(); setResourceContent(null, null); focusActivity(undefined); vi.useRealTimers(); vi.unstubAllGlobals(); delete document.startViewTransition })

function Fixture() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const resources = pathname.startsWith("/resources")
  return <ActivityDockLayout>
    <ActivityMenu />
    <output data-testid="resource-current-route">{pathname}</output>
    <button onClick={() => navigate("/resources")}>项目页</button><button onClick={() => navigate("/browser")}>浏览器页</button><button onClick={() => navigate("/git")}>其他页</button>
    <button {...resourceBrowserDragProps(resources)}>浏览器入口</button>
    <ActivitySurface id="resources" visible={resources}>
      <aside>项目目录</aside><ResourceBrowserContent active={resources}><input aria-label="编辑器草稿" defaultValue="editor draft" /></ResourceBrowserContent>
    </ActivitySurface>
    <BrowserKeepAlive />
  </ActivityDockLayout>
}

function pointer(target: Element | Window, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" } })
  fireEvent(target, event)
}

it("drags the actual activity-menu browser row into the project without navigating away", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  pointer(screen.getByRole("button", { name: "活动栏菜单" }), "pointerdown", 10, 10)
  const row = await screen.findByRole("menuitem", { name: "浏览器" })
  pointer(row, "pointerdown", 1100, 80)
  pointer(window, "pointermove", 900, 300)
  expect(getResourceBrowser().dragging).toBe(true)
  expect(document.querySelector(".resource-browser-drop")).toBeTruthy()
  const preview = document.querySelector<HTMLElement>(".resource-browser-drag-preview")!
  expect(preview.textContent).toContain("浏览器")
  expect(preview.dataset.canDrop).toBe("true")
  expect(preview.getAttribute("aria-hidden")).toBe("true")
  pointer(window, "pointermove", 500, 320)
  await waitFor(() => expect(preview.style.transform).toBe("translate3d(514px, 334px, 0)"))
  pointer(window, "pointerup", 900, 300)
  await screen.findByTestId("browser")
  expect(getResourceBrowser()).toMatchObject({ attached: true, dragging: false })
  expect(screen.getByTestId("browser").dataset.embedded).toBe("true")
  expect(screen.queryByRole("menu")).toBeNull()
  expect(document.querySelector(".resource-browser-drag-preview")).toBeNull()
  expect(document.documentElement.classList.contains("resource-browser-pointer-dragging")).toBe(false)
})

it("cancels a menu drag outside the content and keeps ordinary clicks working", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  pointer(screen.getByRole("button", { name: "活动栏菜单" }), "pointerdown", 10, 10)
  const row = await screen.findByRole("menuitem", { name: "浏览器" })
  pointer(row, "pointerdown", 1100, 80)
  pointer(window, "pointermove", 100, 300)
  expect(document.querySelector<HTMLElement>(".resource-browser-drag-preview")!.dataset.canDrop).toBe("false")
  pointer(window, "pointerup", 100, 300)
  fireEvent.click(row)
  expect(getResourceBrowser()).toMatchObject({ attached: false, dragging: false })
  expect(screen.getByRole("menu")).toBeTruthy()
  pointer(row, "pointerdown", 1100, 80)
  pointer(row, "pointerup", 1100, 80)
  fireEvent.click(row)
  await screen.findByTestId("browser")
  expect(screen.getByTestId("browser").dataset.embedded).toBe("false")
})

it("removes the floating drag card and drop target when Escape cancels dragging", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  pointer(screen.getByRole("button", { name: "活动栏菜单" }), "pointerdown", 10, 10)
  const row = await screen.findByRole("menuitem", { name: "浏览器" })
  pointer(row, "pointerdown", 1100, 80)
  pointer(window, "pointermove", 500, 320)
  expect(document.querySelector(".resource-browser-drag-preview")).toBeTruthy()
  fireEvent.keyDown(window, { key: "Escape" })
  expect(getResourceBrowser()).toMatchObject({ dragging: false, dragPointer: null, attached: false })
  expect(document.querySelector(".resource-browser-drag-preview")).toBeNull()
  expect(document.querySelector(".resource-browser-drop")).toBeNull()
})

it("disables the independent browser menu while embedded and restores it after removing the layer", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  pointer(screen.getByRole("button", { name: "活动栏菜单" }), "pointerdown", 10, 10)
  const browser = await screen.findByRole("menuitem", { name: "浏览器" })
  expect(browser.getAttribute("aria-disabled")).toBe("true")
  expect(browser.draggable).toBe(false)
  expect(screen.getByRole("menuitem", { name: "项目资源库" }).getAttribute("aria-current")).toBe("page")
  fireEvent.click(browser)
  expect(screen.getByTestId("resource-current-route").textContent).toBe("/resources")
  act(detachResourceBrowser)
  expect(browser.getAttribute("aria-disabled")).not.toBe("true")
  fireEvent.click(browser)
  expect(screen.getByTestId("resource-current-route").textContent).toBe("/browser")
  expect(screen.getByTestId("browser").dataset.embedded).toBe("false")
})

it("redirects browser navigation from another page to the project and exchanges to its browser layer", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  const draft = await screen.findByRole("textbox", { name: "网页草稿" })
  fireEvent.change(draft, { target: { value: "kept browser" } })
  act(() => showResourceLayer("resources"))
  fireEvent.click(screen.getByRole("button", { name: "其他页" }))
  expect(getResourceBrowser().host).toBeNull()
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  fireEvent.click(screen.getByRole("button", { name: "浏览器页" }))
  expect(screen.getByTestId("resource-current-route").textContent).toBe("/resources")
  expect(getResourceBrowser()).toMatchObject({ attached: true, front: "browser", motion: { from: "resources", to: "browser" } })
  expect(screen.getByTestId("browser").dataset.embedded).toBe("true")
  act(() => finishResourceLayerMotion(getResourceBrowser().motion!.id))
  expect(screen.getByRole("textbox", { name: "网页草稿" })).toBe(draft)
  expect(draft).toHaveProperty("value", "kept browser")
  expect(getActivityDockState().focused).toBe("browser")
  expect(guest.detached).toBe(0)
})

it("opens links in the embedded browser through the resources route", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  act(() => showResourceLayer("resources"))
  const push = vi.fn()
  act(() => openInAppBrowser("https://example.test/new", push))
  expect(push).toHaveBeenCalledExactlyOnceWith("/resources")
  expect(getResourceBrowser().front).toBe("browser")
  expect(sessionStorage.getItem("vessel-browser-pending-url")).toBe("https://example.test/new")
  sessionStorage.removeItem("vessel-browser-pending-url")
})

it("accepts only a browser drag from the project library and targets its content, preserving the sidebar", async () => {
  render(<MemoryRouter initialEntries={["/git"]}><Fixture /></MemoryRouter>)
  expect(screen.getByRole("button", { name: "浏览器入口" }).draggable).toBe(false)
  fireEvent.click(screen.getByRole("button", { name: "项目页" }))
  const entry = screen.getByRole("button", { name: "浏览器入口" })
  expect(entry.draggable).toBe(true)
  const setData = vi.fn()
  const dataTransfer = { setData, types: [] as string[], effectAllowed: "", dropEffect: "" }
  fireEvent.dragStart(entry, { dataTransfer })
  const target = document.querySelector<HTMLElement>(".resource-browser-drop")!
  expect(target.style.left).toBe("280px")
  expect(target.style.width).toBe("920px")
  fireEvent.drop(target, { dataTransfer })
  expect(getResourceBrowser().attached).toBe(false)
  dataTransfer.types = [setData.mock.calls[0][0]]
  fireEvent.dragOver(target, { dataTransfer })
  expect(dataTransfer.dropEffect).toBe("copy")
  fireEvent.drop(target, { dataTransfer })
  await screen.findByTestId("browser")
  expect(getResourceBrowser()).toMatchObject({ attached: true, front: "browser", dragging: false })
  const browser = document.querySelector<HTMLElement>('[data-activity-surface="browser"]')!
  expect(browser.style.left).toBe("280px")
  expect(browser.style.width).toBe("920px")
  expect(screen.getByText("项目目录").closest<HTMLElement>('[data-activity-surface="resources"]')!.style.display).toBe("flex")
  expect(screen.getByTestId("browser").dataset.embedded).toBe("true")
  const host = getResourceBrowser().host!
  host.getBoundingClientRect = () => ({ left: 360, top: 48, width: 840, height: 752, right: 1200, bottom: 800 }) as DOMRect
  fireEvent(window, new Event("resize"))
  expect(browser.style.left).toBe("360px")
  expect(browser.style.width).toBe("840px")
  expect(getResourceBrowser().bounds).toEqual({ left: 360, top: 48, width: 840, height: 752 })
})

it("waits for hover, cancels early departures and orders bookmarks by the actual front layer", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  const edge = document.querySelector<HTMLElement>(".resource-layer-edge")!
  fireEvent.mouseEnter(edge)
  const group = screen.getByRole("group", { name: "内容图层（从上到下）" })
  const resources = within(group).getByRole("button", { name: /项目资源库/ })
  fireEvent.mouseEnter(resources)
  act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY - 1))
  expect(getResourceBrowser().front).toBe("browser")
  fireEvent.mouseLeave(resources, { relatedTarget: edge })
  act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY))
  expect(getResourceBrowser().front).toBe("browser")
  fireEvent.mouseEnter(resources)
  act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY))
  expect(getResourceBrowser().front).toBe("resources")
  expect(screen.getByRole("group", { name: "内容图层（从上到下）" })).toBeTruthy()
  act(() => vi.advanceTimersByTime(LAYER_BOOKMARK_HIDE_DELAY - 1))
  expect(screen.getByRole("group", { name: "内容图层（从上到下）" })).toBeTruthy()
  act(() => vi.advanceTimersByTime(1))
  expect(screen.queryByRole("group", { name: "内容图层（从上到下）" })).toBeNull()
  expect(getActivityDockState().focused).toBe("resources")
  expect(document.querySelector<HTMLElement>('[data-activity-surface="browser"]')!.style.display).toBe("none")
  // Staying over the handle after the popup disappears must not reopen it.
  fireEvent.mouseEnter(edge)
  fireEvent.mouseMove(edge, { clientX: 10, clientY: 20 })
  act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY * 5))
  expect(screen.queryByRole("group", { name: "内容图层（从上到下）" })).toBeNull()
  expect(getResourceBrowser().front).toBe("resources")
  fireEvent.mouseLeave(edge, { relatedTarget: document.body })
  fireEvent.mouseEnter(edge)
  fireEvent.mouseEnter(screen.getByRole("button", { name: /浏览器.*悬停/ }))
  act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY))
  expect(getResourceBrowser().front).toBe("browser")
})

it("exchanges layers after a continuous three-second hover over the handle and cancels early departures", async () => {
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  const handle = screen.getByRole("button", { name: "切换项目与浏览器图层" })
  const edge = document.querySelector(".resource-layer-edge")!
  fireEvent.mouseEnter(handle)
  act(() => vi.advanceTimersByTime(2999))
  expect(getResourceBrowser().front).toBe("browser")
  fireEvent.mouseLeave(handle, { relatedTarget: edge })
  act(() => vi.advanceTimersByTime(1000))
  expect(getResourceBrowser().front).toBe("browser")
  fireEvent.mouseOut(edge, { relatedTarget: handle })
  act(() => vi.advanceTimersByTime(2999))
  expect(getResourceBrowser().front).toBe("browser")
  act(() => vi.advanceTimersByTime(1))
  expect(getResourceBrowser().front).toBe("resources")
  act(() => vi.advanceTimersByTime(LAYER_BOOKMARK_HIDE_DELAY - 1))
  expect(handle.getAttribute("aria-expanded")).toBe("true")
  act(() => vi.advanceTimersByTime(1))
  expect(handle.getAttribute("aria-expanded")).toBe("false")
  act(() => vi.advanceTimersByTime(6000))
  expect(getResourceBrowser().front).toBe("resources")
})

it.each([true, false])("clicking the handle swaps immediately and cancels its pending hover without a second swap (reduced motion=%s)", async reduced => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: reduced })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  const handle = screen.getByRole("button", { name: "切换项目与浏览器图层" })
  for (const front of ["resources", "browser"]) {
    fireEvent.mouseEnter(handle)
    act(() => vi.advanceTimersByTime(100))
    fireEvent.click(handle)
    expect(getResourceBrowser().front).toBe(front)
    if (!reduced) act(() => finishResourceLayerMotion(getResourceBrowser().motion!.id))
    act(() => vi.advanceTimersByTime(LAYER_BOOKMARK_HIDE_DELAY - 1))
    expect(handle.getAttribute("aria-expanded")).toBe("true")
    act(() => vi.advanceTimersByTime(1))
    expect(handle.getAttribute("aria-expanded")).toBe("false")
    act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY * 2))
    expect(getResourceBrowser()).toMatchObject({ front, motion: null })
  }
})

it("does not repeatedly swap after the exchange animation puts another bookmark under the pointer", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  fireEvent.mouseEnter(document.querySelector(".resource-layer-edge")!)
  fireEvent.mouseEnter(screen.getByRole("button", { name: /项目资源库.*悬停/ }))
  act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY + LAYER_MOTION_DURATION + 80))
  expect(getResourceBrowser()).toMatchObject({ front: "resources", motion: null })
  act(() => vi.advanceTimersByTime(LAYER_BOOKMARK_HIDE_DELAY))
  expect(screen.queryByRole("group", { name: "内容图层（从上到下）" })).toBeNull()
  const edge = document.querySelector(".resource-layer-edge")!
  for (let index = 0; index < 4; index++) {
    fireEvent.mouseEnter(edge)
    fireEvent.mouseMove(edge, { clientX: 1000 + index, clientY: 400 + index })
    act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY + LAYER_MOTION_DURATION + 80))
    expect(getResourceBrowser()).toMatchObject({ front: "resources", motion: null })
    expect(screen.queryByRole("group", { name: "内容图层（从上到下）" })).toBeNull()
  }
  fireEvent.click(screen.getByRole("button", { name: "切换项目与浏览器图层" }))
  expect(getResourceBrowser().front).toBe("browser")
})

it.each([true, false])("reopens bookmarks from the handle after each swap without requiring an edge mouseleave (reduced motion=%s)", async reduced => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: reduced })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  const edge = document.querySelector(".resource-layer-edge")!
  const handle = screen.getByRole("button", { name: "切换项目与浏览器图层" })
  fireEvent.mouseEnter(handle)
  for (const target of ["项目资源库", "浏览器", "项目资源库"]) {
    fireEvent.mouseEnter(screen.getByRole("button", { name: new RegExp(`${target}.*悬停`) }))
    act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY))
    if (!reduced) {
      // Hover arriving during the animation must not keep the palette open.
      fireEvent.mouseOut(edge, { relatedTarget: handle })
      act(() => finishResourceLayerMotion(getResourceBrowser().motion!.id))
    }
    expect(screen.getByRole("group", { name: "内容图层（从上到下）" })).toBeTruthy()
    act(() => vi.advanceTimersByTime(LAYER_BOOKMARK_HIDE_DELAY))
    expect(screen.queryByRole("group", { name: "内容图层（从上到下）" })).toBeNull()
    expect(handle.getAttribute("aria-expanded")).toBe("false")
    const front = getResourceBrowser().front
    act(() => vi.advanceTimersByTime(LAYER_HOVER_DELAY * 3))
    expect(getResourceBrowser().front).toBe(front)
    // Native webview crossings can omit the outer edge's leave event.
    fireEvent.mouseOut(edge, { relatedTarget: handle })
    expect(handle.getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByRole("group", { name: "内容图层（从上到下）" })).toBeTruthy()
  }
})

it("retains one connected native guest and unsaved drafts across embedding, layer and route switches", async () => {
  render(<MemoryRouter initialEntries={["/browser"]}><Fixture /></MemoryRouter>)
  const draft = await screen.findByRole("textbox", { name: "网页草稿" }) as HTMLInputElement
  fireEvent.change(draft, { target: { value: "unsaved" } })
  fireEvent.click(screen.getByRole("button", { name: "项目页" }))
  const editor = screen.getByRole("textbox", { name: "编辑器草稿" }) as HTMLInputElement
  fireEvent.change(editor, { target: { value: "unsaved editor" } })
  act(attachResourceBrowser)
  expect(screen.getByRole("textbox", { name: "网页草稿" })).toBe(draft)
  fireEvent.mouseEnter(document.querySelector(".resource-layer-edge")!)
  fireEvent.click(screen.getByRole("button", { name: /项目资源库.*悬停/ }))
  expect(editor.value).toBe("unsaved editor")
  await waitFor(() => expect(screen.queryByRole("group", { name: "内容图层（从上到下）" })).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "切换项目与浏览器图层" }))
  expect(getResourceBrowser().front).toBe("browser")
  fireEvent.click(screen.getByRole("button", { name: "其他页" }))
  expect(getResourceBrowser().host).toBeNull()
  expect(document.querySelector(".resource-layer-edge")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "浏览器页" }))
  expect(screen.getByRole("textbox", { name: "网页草稿" })).toBe(draft)
  expect(draft.value).toBe("unsaved")
  expect(screen.getByTestId("browser").dataset.embedded).toBe("true")
  expect(screen.getByTestId("resource-current-route").textContent).toBe("/resources")
  await waitFor(() => expect(guest.mounts).toBe(1))
  expect(guest.unmounts).toBe(0)
  expect(guest.detached).toBe(0)
  fireEvent.click(screen.getByRole("button", { name: "项目页" }))
  expect(getActivityDockState().focused).toBe("browser")
  fireEvent.mouseEnter(document.querySelector(".resource-layer-edge")!)
  fireEvent.click(screen.getByRole("button", { name: "移出浏览器图层" }))
  expect(getResourceBrowser().attached).toBe(false)
  expect(screen.getByRole("textbox", { name: "编辑器草稿" })).toBe(editor)
})

it("slides both live layers and bookmarks, then exchanges depth while preserving the project sidebar", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  document.startViewTransition = vi.fn()
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  const editor = document.querySelector<HTMLInputElement>('[aria-label="编辑器草稿"]')!
  const webpage = document.querySelector<HTMLInputElement>('[aria-label="网页草稿"]')!
  const browser = webpage.closest<HTMLElement>('[data-activity-surface="browser"]')!
  const documents = editor.closest<HTMLElement>('[data-resource-layer-surface="resources"]')!
  fireEvent.change(editor, { target: { value: "kept editor" } })
  fireEvent.change(webpage, { target: { value: "kept webpage" } })
  vi.useFakeTimers()
  act(() => showResourceLayer("resources"))
  const motion = getResourceBrowser().motion!
  expect(motion).toMatchObject({ from: "browser", to: "resources", raised: false })
  expect(browser.style.display).toBe("flex")
  expect(documents.style.display).toBe("flex")
  expect(documents.style.left).toBe("280px")
  expect(Number(documents.style.zIndex)).toBeLessThan(Number(browser.style.zIndex))
  expect(documents.firstElementChild?.getAttribute("data-resource-layer-motion")).toBe("incoming")
  expect(browser.querySelector("[data-resource-layer-motion]")?.getAttribute("data-resource-layer-motion")).toBe("outgoing")
  const bookmarks = screen.getByRole("group", { name: "内容图层（从上到下）" })
  expect(within(bookmarks).getByRole("button", { name: /项目资源库/ }).dataset.resourceBookmarkMotion).toBe("incoming")
  expect(within(bookmarks).getByRole("button", { name: /浏览器.*悬停/ }).dataset.resourceBookmarkMotion).toBe("outgoing")
  expect(document.querySelector(".resource-layer-motion-shield")).not.toBeNull()
  expect(getActivityDockState().focused).toBeUndefined()
  act(() => vi.advanceTimersByTime(LAYER_RAISE_DELAY))
  expect(Number(documents.style.zIndex)).toBeGreaterThan(Number(browser.style.zIndex))
  for (const name of ["animationend", "webkitAnimationEnd"]) fireEvent(documents.firstElementChild!, new Event(name, { bubbles: true }))
  expect(getResourceBrowser().motion).toBeNull()
  expect(browser.style.display).toBe("none")
  expect(documents.style.display).toBe("flex")
  expect(getActivityDockState().focused).toBe("resources")
  expect(editor.value).toBe("kept editor")
  expect(webpage.value).toBe("kept webpage")
  expect(guest.mounts).toBe(1)
  expect(guest.detached).toBe(0)
  expect(document.querySelectorAll("[data-resource-layer-motion]")).toHaveLength(0)
  expect(document.startViewTransition).not.toHaveBeenCalled()
  expect(document.documentElement.dataset.pageTransition).toBeUndefined()
})

it("queues a reverse request and cancels motion cleanly when leaving the project", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  act(() => showResourceLayer("resources"))
  const first = getResourceBrowser().motion!.id
  act(() => showResourceLayer("browser"))
  expect(getResourceBrowser().motion!.id).toBe(first)
  act(() => finishResourceLayerMotion(first))
  expect(getResourceBrowser().motion).toMatchObject({ from: "resources", to: "browser" })
  act(() => finishResourceLayerMotion(first)) // A stale animationend must not finish the reverse.
  expect(getResourceBrowser().motion).not.toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "其他页" }))
  expect(getResourceBrowser().motion).toBeNull()
  expect(getResourceBrowser().host).toBeNull()
  expect(document.querySelector(".resource-layer-motion-shield")).toBeNull()
  act(() => vi.advanceTimersByTime(LAYER_MOTION_DURATION * 3))
  expect(getActivityDockState().focused).toBe("git")
  expect(guest.detached).toBe(0)
})

it("prepares and releases native console frames without starting a page transition", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  const prepare = vi.fn(async () => {})
  const finish = vi.fn(async () => {})
  const stop = registerPageTransitionSurface({ prepare, finish })
  try {
    await act(async () => showResourceLayer("resources"))
    const id = getResourceBrowser().motion!.id
    expect(prepare).toHaveBeenCalledWith(id)
    expect(finish).not.toHaveBeenCalled()
    act(() => finishResourceLayerMotion(id))
    expect(finish).toHaveBeenCalledWith(id)
  } finally { stop() }
})

it("keeps bookmarks visible during preparation and animation, then hides them 300ms after completion", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  let ready!: () => void
  const stop = registerPageTransitionSurface({ prepare: () => new Promise<void>(resolve => { ready = resolve }), finish: vi.fn(async () => {}) })
  try {
    fireEvent.mouseEnter(document.querySelector(".resource-layer-edge")!)
    fireEvent.click(screen.getByRole("button", { name: /项目资源库.*悬停/ }))
    expect(getResourceBrowser().motion).toBeNull()
    expect(screen.getByRole("group", { name: "内容图层（从上到下）" })).toBeTruthy()
    await act(async () => { ready(); await Promise.resolve() })
    expect(getResourceBrowser().motion).not.toBeNull()
    expect(screen.getByRole("group", { name: "内容图层（从上到下）" })).toBeTruthy()
    act(() => finishResourceLayerMotion(getResourceBrowser().motion!.id))
    act(() => vi.advanceTimersByTime(299))
    expect(screen.getByRole("group", { name: "内容图层（从上到下）" })).toBeTruthy()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByRole("group", { name: "内容图层（从上到下）" })).toBeNull()
    expect(screen.getByRole("button", { name: "切换项目与浏览器图层" }).getAttribute("aria-expanded")).toBe("false")
  } finally { stop() }
})

it("bounds slow native preparation and settles even if CSS animationend never arrives", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  vi.useFakeTimers()
  const finish = vi.fn(async () => {})
  const stop = registerPageTransitionSurface({ prepare: () => new Promise(() => {}), finish })
  try {
    act(() => showResourceLayer("resources"))
    expect(getResourceBrowser().motion).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(LAYER_PREPARE_TIMEOUT))
    const id = getResourceBrowser().motion!.id
    expect(getResourceBrowser().front).toBe("resources")
    act(() => vi.advanceTimersByTime(LAYER_MOTION_DURATION + 80))
    expect(getResourceBrowser().motion).toBeNull()
    expect(finish).toHaveBeenCalledWith(id)
    expect(getActivityDockState().focused).toBe("resources")
    expect(document.querySelector(".resource-layer-motion-shield")).toBeNull()
  } finally { stop() }
})

it("ignores a native preview that finishes after navigation cancelled its layer switch", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
  render(<MemoryRouter initialEntries={["/resources"]}><Fixture /></MemoryRouter>)
  act(attachResourceBrowser)
  await screen.findByTestId("browser")
  let ready!: () => void
  const finish = vi.fn(async () => {})
  const stop = registerPageTransitionSurface({ prepare: () => new Promise<void>(resolve => { ready = resolve }), finish })
  try {
    act(() => showResourceLayer("resources"))
    fireEvent.click(screen.getByRole("button", { name: "其他页" }))
    expect(finish).toHaveBeenCalledOnce()
    await act(async () => { ready(); await Promise.resolve() })
    expect(getResourceBrowser().motion).toBeNull()
    expect(getActivityDockState().focused).toBe("git")
    expect(document.querySelector(".resource-layer-motion-shield")).toBeNull()
  } finally { stop() }
})
