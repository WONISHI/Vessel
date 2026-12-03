import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom"
import LayoutAside from "@/components/workspace/components/layout-aside"
import LayoutActivityBar from "@/components/layout/activity-bar"
import { WorkspaceRouteCache } from "@/components/workspace-route-cache"
import { createMemoryHistory, createRouter } from "@vessel/react-router"
import { RouterProvider } from "@vessel/react-router/components"

vi.mock("@vessel/react-router", async importOriginal => {
  const original = await importOriginal<typeof import("@vessel/react-router")>()
  const { useContext } = await import("react")
  const { useNavigate } = await import("react-router-dom")
  return { ...original, useRouter: () => { const navigate = useNavigate(); return useContext(original.AppRouterContext) ?? { push: navigate } } }
})
vi.mock("@/components/ui/sidebar", () => ({
  useSidebar: () => ({ open: true, setOpen: vi.fn(), setOpenMobile: vi.fn(), isMobile: false, width: 280, setWidth: vi.fn() }),
  SidebarTrigger: () => <button>侧栏</button>,
  Sidebar: ({ children }: any) => children
}))
vi.mock("@/components/ui/resizable-split", () => ({
  ResizableSplit: ({ pane, children }: any) => (
    <>
      {pane}
      {children}
    </>
  )
}))
vi.mock("@/components/workspace/components/layout-aside/layout-workspace-sidebar", () => ({ default: ({ activity }: any) => <span data-testid="cached-sidebar">{activity}</span> }))
vi.mock("@/components/workspace/components/layout-aside/project-library", () => ({ ProjectLibrary: () => null }))
vi.mock("@/components/layout/activity-bar/update-bell", () => ({ UpdateBell: () => null }))
vi.mock("@/pages/resources/library-state", () => ({ selectLastPinned: vi.fn() }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("restores the cached workspace rail and sidebar after Git renders a different rail", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  Object.defineProperty(window, "electronAPI", { configurable: true, value: { getSettings: vi.fn(async () => ({ backup: {} })), getBackupStatus: vi.fn(async () => ({})) } })
  const router = createRouter({ history: createMemoryHistory(["/editor/file"]), routes: [{ component: WorkspaceRouteCache, children: [
    { path: "/editor", component: () => <LayoutAside><span>工作区文档</span></LayoutAside>, children: [{ path: "file", component: () => null }] },
    { path: "/git", component: () => <><LayoutActivityBar activity="git" onActivityChange={() => {}} /><span>Git 页面</span></> }
  ] }] })
  render(<RouterProvider router={router} />)
  fireEvent.click(await screen.findByRole("button", { name: "Git" }))
  expect(await screen.findByText("Git 页面")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "工作区" }))
  await waitFor(() => expect((screen.getByText("Git 页面").closest("[data-activity-surface]") as HTMLElement).style.display).toBe("none"))
  expect(screen.getByRole("button", { name: "工作区" }).getAttribute("aria-pressed")).toBe("true")
  expect(screen.getByRole("button", { name: "Git" }).getAttribute("aria-pressed")).toBe("false")
  expect(screen.getByTestId("cached-sidebar").textContent).toBe("files")
})

it("lets the graph use the file sidebar area and restores it when returning to a document", () => {
  Object.defineProperty(window, "electronAPI", { configurable: true, value: { getSettings: vi.fn(async () => ({ backup: {} })), getBackupStatus: vi.fn(async () => ({})) } })
  function Page() {
    const navigate = useNavigate()
    return <LayoutAside><button onClick={() => navigate('/editor/graph')}>打开图谱</button><button onClick={() => navigate('/editor/file')}>返回文档</button></LayoutAside>
  }
  render(<MemoryRouter initialEntries={['/editor/file']}><Routes><Route path="/editor/*" element={<Page />} /></Routes></MemoryRouter>)
  expect(screen.getByTestId('cached-sidebar')).toBeTruthy()
  fireEvent.click(screen.getByText('打开图谱'))
  expect(screen.queryByTestId('cached-sidebar')).toBeNull()
  expect(screen.getByRole('navigation', { name: '工作台活动栏' })).toBeTruthy()
  fireEvent.click(screen.getByText('返回文档'))
  expect(screen.getByTestId('cached-sidebar')).toBeTruthy()
})
