import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createElement, useEffect } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom"
import { ActivityDockLayout } from "@/features/activity-dock/layout"
import { ActivitySurface } from "@/features/activity-dock/surface"
import { ActivitySurfaceContext, useActivityShortcutGuard } from "@/features/activity-dock/context"
import { focusActivity, getActivityDockState } from "@/features/activity-dock/state"

afterEach(() => { cleanup(); focusActivity(undefined); localStorage.clear(); vi.unstubAllGlobals() })

it("discards the retired corner layout and exposes no activity drop targets or floating panels", () => {
  localStorage.setItem("vessel-activity-docks-v1", JSON.stringify([
    { id: "browser", side: "left", width: 420, height: 300, x: 20, y: 40 },
    { id: "resources", side: "floating", width: 600, height: 400, x: 200, y: 100 }
  ]))
  render(<MemoryRouter initialEntries={["/editor"]}><ActivityDockLayout><button>普通活动入口</button></ActivityDockLayout></MemoryRouter>)
  expect(localStorage.getItem("vessel-activity-docks-v1")).toBeNull()
  expect(getActivityDockState().focused).toBe("files")
  const main = document.querySelector<HTMLElement>(".activity-main-area")!
  fireEvent.dragStart(screen.getByRole("button"), { dataTransfer: { setData: vi.fn() } })
  fireEvent.drop(main, { dataTransfer: { getData: () => "browser" } })
  expect(document.querySelector(".activity-drop-surface, .activity-dock-frame, [data-activity-dock]")).toBeNull()
  expect(main.style.paddingLeft).toBe("")
  expect(main.style.paddingRight).toBe("")
})

it("keeps cached page state and native webviews connected through normal activity navigation", () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const mounted = vi.fn(), unmounted = vi.fn(), detached = vi.fn()
  const tag = `test-guest-${crypto.randomUUID()}`
  customElements.define(tag, class extends HTMLElement { disconnectedCallback() { detached() } })
  function Page() {
    useEffect(() => { mounted(); return unmounted }, [])
    return <><input aria-label="网页草稿" defaultValue="draft" />{createElement(tag)}</>
  }
  function Main() {
    const navigate = useNavigate()
    const location = useLocation()
    return <ActivityDockLayout>
      <button onClick={() => navigate("/git")}>切换 Git</button>
      <button onClick={() => navigate("/browser")}>返回浏览器</button>
      <ActivitySurface id="browser" visible={location.pathname === "/browser"}><Page /></ActivitySurface>
    </ActivityDockLayout>
  }
  render(<MemoryRouter initialEntries={["/browser"]}><Main /></MemoryRouter>)
  const input = screen.getByRole("textbox", { name: "网页草稿" }) as HTMLInputElement
  fireEvent.change(input, { target: { value: "unsaved page state" } })
  fireEvent.click(screen.getByRole("button", { name: "切换 Git" }))
  expect(input.closest<HTMLElement>("[data-activity-surface]")!.style.display).toBe("none")
  expect(getActivityDockState().focused).toBe("git")
  fireEvent.click(screen.getByRole("button", { name: "返回浏览器" }))
  expect(screen.getByRole("textbox", { name: "网页草稿" })).toBe(input)
  expect(input.value).toBe("unsaved page state")
  expect(getActivityDockState().focused).toBe("browser")
  expect(mounted).toHaveBeenCalledOnce()
  expect(unmounted).not.toHaveBeenCalled()
  expect(detached).not.toHaveBeenCalled()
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
