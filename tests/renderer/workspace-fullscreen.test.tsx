import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useContext, type ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { PageToolsMenu } from "@/components/layout/page-tools-menu"
import LayoutMain from "@/components/workspace/components/layout-main"
import { WorkspaceContext, type WorkspaceContextType } from "@/components/workspace/types/workspace"
import { WorkspaceFullscreenProvider } from "@/components/workspace/workspace-fullscreen"
import { WorkspaceFullscreen } from "@/components/workspace/workspace-fullscreen-state"
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar"

vi.mock("@/components/core/canvas/index", () => ({ default: () => null }))
vi.mock("@/components/workspace/components/layout-main/document-tabs", () => ({ DocumentTabs: () => <textarea aria-label="当前文档" defaultValue="未保存的编辑" /> }))
vi.mock("@/components/workspace/components/layout-main/file-search", () => ({ FileSearch: () => null }))
vi.mock("@/components/workspace/components/layout-main/terminal-panel", () => ({ TerminalPanel: () => null }))
vi.mock("@/components/backup-status", () => ({ BackupStatus: () => null }))
vi.mock("@/components/ui/status-bar", () => ({ StatusBar: () => null }))
vi.mock("@/components/ui/tooltip", () => ({ TooltipProvider: ({ children }: { children: ReactNode }) => children, Tooltip: ({ children }: { children: ReactNode }) => children, TooltipTrigger: ({ children }: { children: ReactNode }) => children, TooltipContent: () => null }))
vi.mock("@/components/ui/resizable-panels", () => ({ ResizablePanelGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>, ResizablePanel: ({ children }: { children: ReactNode }) => <div>{children}</div>, ResizableHandle: () => null }))
vi.mock("@/components/ui/sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  window.electronAPI = { getSettings: vi.fn(async () => ({})), getAppState: vi.fn(async () => []), setAppState: vi.fn(async () => {}) } as any
})
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

function State({ name }: { name: string }) {
  const { open } = useSidebar()
  return <output aria-label={name}>{`${open}:${useContext(WorkspaceFullscreen)}`}</output>
}
const openMenu = () => fireEvent.keyDown(screen.getByRole("button", { name: "页面工具" }), { key: "Enter" })

it.each(["/editor/file", "/resources/file"].flatMap(path => [true, false].map(open => ({ path, open }))))("toggles the visible sidebar and tabs in $path and restores its previous sidebar state ($open)", async ({ path, open }) => {
  const files = [{ path: "/project/a.md", name: "a.md" }]
  const workspace = { workspace: { path: "/project", name: "project", files: [] }, openFiles: files, activeFilePath: files[0].path, openWorkspaceFile: vi.fn(), closeWorkspaceFile: vi.fn(), closeWorkspaceFiles: vi.fn(), navigateToWorkspaceHome: vi.fn() } as unknown as WorkspaceContextType
  render(<MemoryRouter initialEntries={[path]}>
    <PageToolsMenu browser={false} />
    <SidebarProvider defaultOpen={open}><WorkspaceFullscreenProvider active><State name="当前布局" /><WorkspaceContext.Provider value={workspace}><LayoutMain resources={path.startsWith("/resources")} /></WorkspaceContext.Provider></WorkspaceFullscreenProvider></SidebarProvider>
    <div hidden><SidebarProvider><WorkspaceFullscreenProvider active><State name="缓存布局" /></WorkspaceFullscreenProvider></SidebarProvider></div>
    <SidebarProvider><WorkspaceFullscreenProvider active={false}><State name="非活动布局" /></WorkspaceFullscreenProvider></SidebarProvider>
  </MemoryRouter>)
  const editor = screen.getByRole("textbox", { name: "当前文档" })
  fireEvent.change(editor, { target: { value: "继续编辑的草稿" } })
  expect(screen.getByRole("navigation", { name: "已打开的标签" })).toBeTruthy()
  openMenu()
  fireEvent.click(screen.getByRole("menuitem", { name: "全屏", exact: true }))
  expect(screen.getByLabelText("当前布局").textContent).toBe("false:true")
  expect(screen.queryByRole("navigation", { name: "已打开的标签" })).toBeNull()
  expect(screen.getByLabelText("缓存布局").textContent).toBe("true:false")
  expect(screen.getByLabelText("非活动布局").textContent).toBe("true:false")
  expect(screen.getByRole("textbox", { name: "当前文档" })).toBe(editor)
  expect(editor).toHaveProperty("value", "继续编辑的草稿")
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
  openMenu()
  fireEvent.click(screen.getByRole("menuitem", { name: "退出全屏" }))
  expect(screen.getByLabelText("当前布局").textContent).toBe(`${open}:false`)
  expect(screen.getByRole("navigation", { name: "已打开的标签" })).toBeTruthy()
  expect(screen.getByRole("textbox", { name: "当前文档" })).toBe(editor)
  expect(workspace.closeWorkspaceFile).not.toHaveBeenCalled()
})
