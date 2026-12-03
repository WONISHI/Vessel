import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createElement, useEffect } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { createMemoryHistory, createRouter, useRouter } from "@vessel/react-router"
import { RouterProvider } from "@vessel/react-router/components"
import { Outlet, useLocation, useNavigate } from "react-router-dom"
import { ActivityDockLayout } from "@/features/activity-dock/layout"
import { ActivitySurface } from "@/features/activity-dock/surface"
import { ActivitySurfaceContext, useActivityShortcutGuard } from "@/features/activity-dock/context"
import { closeActivityDock, dockActivity, dockLayout, dockSideAt, focusActivity, getActivityDockState } from "@/features/activity-dock/state"
import { WorkspaceRouteCache } from "@/components/workspace-route-cache"
import { ActivityDraggable } from "@/features/activity-dock/draggable"
import { ACTIVITY_DRAG_TYPE } from "@/features/activity-dock/drag"

afterEach(() => { cleanup(); for (const panel of getActivityDockState().docks) closeActivityDock(panel.id); localStorage.clear(); vi.unstubAllGlobals() })

it("docks to the closest edge, reserves main space, bounds floating panels, and replaces an occupied edge", () => {
  expect(dockSideAt(10, 400, 1200, 800)).toBe("left")
  expect(dockSideAt(1190, 400, 1200, 800)).toBe("right")
  expect(dockSideAt(600, 40, 1200, 800)).toBe("top")
  expect(dockSideAt(600, 790, 1200, 800)).toBe("bottom")
  expect(dockSideAt(600, 400, 1200, 800)).toBe("floating")
  dockActivity("browser", "right")
  dockActivity("git", "right")
  expect(getActivityDockState().docks.map(panel => panel.id)).toEqual(["git"])
  dockActivity("image", "floating", { x: 9999, y: -99 })
  const layout = dockLayout(getActivityDockState().docks, 1000, 700)
  expect(layout.insets.right).toBeLessThanOrEqual(800)
  const rect = layout.rect(getActivityDockState().docks[1])
  expect(rect.left + rect.width).toBeLessThanOrEqual(1000)
  expect(rect.top).toBe(36)
  expect(JSON.parse(localStorage.getItem("vessel-activity-docks-v1")!)).toHaveLength(2)
})

it.each([
  ["left", "vertical", 64, 0, "ArrowLeft"],
  ["right", "vertical", -64, 0, "ArrowRight"],
  ["top", "horizontal", 0, 64, "ArrowUp"],
  ["bottom", "horizontal", 0, -64, "ArrowDown"]
] as const)("resizes the %s-docked panel from its opposite edge and saves the new size", async (side, orientation, dx, dy, shrinkKey) => {
  vi.stubGlobal("PointerEvent", MouseEvent)
  const router = createRouter({ history: createMemoryHistory(["/editor"]), routes: [{ path: "/editor", component: () => <ActivityDockLayout><p>main</p></ActivityDockLayout> }] })
  render(<RouterProvider router={router} />)
  act(() => dockActivity("browser", side))
  const frame = await screen.findByRole("dialog", { name: "浏览器" })
  const handle = within(frame).getByRole("separator", { name: "调整浏览器面板大小" })
  expect(handle.getAttribute("aria-orientation")).toBe(orientation)
  Object.assign(handle, { setPointerCapture: vi.fn() })
  const before = Number(handle.getAttribute("aria-valuenow"))
  fireEvent.pointerDown(handle, { button: 0, clientX: 400, clientY: 300 })
  fireEvent.pointerMove(handle, { clientX: 400 + dx, clientY: 300 + dy })
  fireEvent.pointerUp(handle)
  const grown = Number(handle.getAttribute("aria-valuenow"))
  expect(grown).toBeGreaterThanOrEqual(before + 63)
  expect(document.querySelector(".activity-dock-resize-cover")).toBeNull()
  fireEvent.keyDown(handle, { key: shrinkKey })
  expect(Number(handle.getAttribute("aria-valuenow"))).toBe(grown - 10)
  const saved = JSON.parse(localStorage.getItem("vessel-activity-docks-v1")!)[0]
  expect(Math.round(orientation === "vertical" ? saved.width : saved.height)).toBe(grown - 10)
})

it("moves an existing activity between its main host and sheet without remounting it", async () => {
  const mounted = vi.fn(), unmounted = vi.fn()
  const detached = vi.fn()
  const tag = `test-guest-${crypto.randomUUID()}`
  customElements.define(tag, class extends HTMLElement { disconnectedCallback() { detached() } })
  function Page() { useEffect(() => { mounted(); return unmounted }, []); return <><input aria-label="draft" defaultValue="draft" />{createElement(tag)}</> }
  const router = createRouter({ history: createMemoryHistory(["/browser"]), routes: [{ path: "/browser", component: () => <ActivityDockLayout><ActivitySurface id="browser" visible><Page /></ActivitySurface></ActivityDockLayout> }] })
  render(<RouterProvider router={router} />)
  const input = await screen.findByLabelText("draft")
  fireEvent.change(input, { target: { value: "unsaved" } })
  act(() => dockActivity("browser", "left"))
  await screen.findByRole("dialog", { name: "浏览器" })
  expect(screen.getByLabelText("draft")).toBe(input)
  expect((input as HTMLInputElement).value).toBe("unsaved")
  act(() => dockActivity("browser", "bottom"))
  expect(mounted).toHaveBeenCalledOnce()
  expect(unmounted).not.toHaveBeenCalled()
  expect(detached).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText("关闭浏览器面板"))
  expect(screen.getByLabelText("draft")).toBe(input)
  expect(input.closest("[data-activity-surface]")?.parentElement).toBe(document.body)
})

it("opens an unvisited activity in a sheet and keeps both native and Vessel route navigation inside it", async () => {
  function Main() { return <ActivityDockLayout><p data-testid="main-location">{useLocation().pathname}</p><ActivityDraggable id="git"><button>drag Git</button></ActivityDraggable><WorkspaceRouteCache /></ActivityDockLayout> }
  function Editor() { return <><input aria-label="editor draft" defaultValue="text" /><Outlet /></> }
  function Git() {
    const navigate = useNavigate(), router = useRouter()
    return <><p>git tool</p><button onClick={() => navigate("/git/file")}>native navigate</button><button onClick={() => void router.push("/git/other")}>vessel navigate</button><Outlet /></>
  }
  const router = createRouter({ history: createMemoryHistory(["/editor"]), routes: [{ component: Main, children: [
    { path: "/editor", component: Editor }, { path: "/git", component: Git, children: [{ path: "file", component: () => <p>git file</p> }, { path: "other", component: () => <p>git other</p> }] }
  ] }] })
  render(<RouterProvider router={router} />)
  const editor = await screen.findByLabelText("editor draft")
  const values = new Map<string, string>()
  const transfer = { types: [ACTIVITY_DRAG_TYPE], setData: (type: string, value: string) => values.set(type, value), getData: (type: string) => values.get(type) }
  fireEvent.dragStart(screen.getByText("drag Git"), { dataTransfer: transfer })
  const drop = new Event("drop", { bubbles: true, cancelable: true })
  Object.defineProperties(drop, { clientX: { value: window.innerWidth - 5 }, clientY: { value: 300 }, dataTransfer: { value: transfer } })
  fireEvent(document.querySelector(".activity-drop-surface")!, drop)
  const sheet = await screen.findByRole("dialog", { name: "Git" })
  const body = document.getElementById(sheet.getAttribute("aria-owns")!)!
  expect(within(body).getByText("git tool")).toBeTruthy()
  fireEvent.click(within(body).getByText("native navigate"))
  expect(await within(body).findByText("git file")).toBeTruthy()
  expect(screen.getByTestId("main-location").textContent).toBe("/editor")
  fireEvent.click(within(body).getByText("vessel navigate"))
  expect(await within(body).findByText("git other")).toBeTruthy()
  expect(screen.getByLabelText("editor draft")).toBe(editor)
  fireEvent.click(screen.getByLabelText("Git返回主页面"))
  await waitFor(() => expect(screen.getByTestId("main-location").textContent).toBe("/git/other"))
})

it("gives shared shortcuts only to the focused activity", () => {
  const browser = vi.fn(), editor = vi.fn()
  function Shortcuts({ run }: { run: () => void }) {
    const owns = useActivityShortcutGuard()
    useEffect(() => { const key = () => { if (owns()) run() }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key) }, [owns, run])
    return null
  }
  render(<><ActivitySurfaceContext.Provider value="browser"><Shortcuts run={browser} /></ActivitySurfaceContext.Provider><ActivitySurfaceContext.Provider value="files"><Shortcuts run={editor} /></ActivitySurfaceContext.Provider></>)
  act(() => focusActivity("browser"))
  fireEvent.keyDown(window, { key: "f", metaKey: true })
  expect(browser).toHaveBeenCalledOnce(); expect(editor).not.toHaveBeenCalled()
  act(() => focusActivity("files"))
  fireEvent.keyDown(window, { key: "f", metaKey: true })
  expect(browser).toHaveBeenCalledOnce(); expect(editor).toHaveBeenCalledOnce()
  act(() => focusActivity(undefined))
  fireEvent.keyDown(window, { key: "f", metaKey: true })
  expect(browser).toHaveBeenCalledOnce(); expect(editor).toHaveBeenCalledOnce()
})
