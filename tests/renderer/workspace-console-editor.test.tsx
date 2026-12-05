import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useEffect, type ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, expect, it, vi } from "vitest"
import LayoutMain from "@/components/workspace/components/layout-main"
import { WorkspaceContext, type WorkspaceContextType } from "@/components/workspace/types/workspace"

const lifecycle = vi.hoisted(() => ({ mount: vi.fn(), unmount: vi.fn() }))
vi.mock("@/components/core/canvas/index", () => ({ default: function Editor() {
  useEffect(() => { lifecycle.mount(); return lifecycle.unmount }, [])
  return <><textarea aria-label="编辑器草稿" defaultValue="draft" /><button type="button" aria-label="代码缩略图">缩略图</button></>
} }))
vi.mock("@/components/workspace/components/layout-main/file-search", () => ({ FileSearch: () => null }))
vi.mock("@/components/workspace/components/layout-main/terminal-panel", () => ({ TerminalPanel: () => <textarea aria-label="终端输入" /> }))
vi.mock("@/components/workspace/components/layout-main/project-problems-panel", () => ({ ProjectProblemsPanel: () => <div>项目问题列表</div> }))
vi.mock("@/components/backup-status", () => ({ BackupStatus: () => null }))
vi.mock("@/components/ui/status-clock", () => ({ StatusClock: () => null }))
vi.mock("@/features/resource-browser/content", () => ({ ResourceBrowserContent: ({ children }: { children: ReactNode }) => children }))
vi.mock("@/components/ui/tooltip", () => ({ Tooltip: ({ children }: { children: ReactNode }) => children, TooltipTrigger: ({ children }: { children: ReactNode }) => children, TooltipContent: () => null }))

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks() })

it("retains the editor while opening, switching and closing bottom panels and clicking its minimap", () => {
  vi.useFakeTimers()
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const files = [{ path: "/console-project/package.json", name: "package.json" }]
  const context = { workspace: { path: "/console-project", name: "project", files: [] }, openFiles: files, activeFilePath: files[0].path, openWorkspaceFile: vi.fn(), closeWorkspaceFile: vi.fn(), closeWorkspaceFiles: vi.fn(), navigateToWorkspaceHome: vi.fn() } as unknown as WorkspaceContextType
  render(<MemoryRouter initialEntries={["/resources/file"]}><WorkspaceContext.Provider value={context}><LayoutMain resources /></WorkspaceContext.Provider></MemoryRouter>)
  const editor = screen.getByRole("textbox", { name: "编辑器草稿" }) as HTMLTextAreaElement
  const minimap = screen.getByRole("button", { name: "代码缩略图" })
  editor.value = "unsaved draft"
  const unchanged = () => {
    expect(screen.getByRole("textbox", { name: "编辑器草稿" })).toBe(editor)
    expect(screen.getByRole("button", { name: "代码缩略图" })).toBe(minimap)
    expect(editor.value).toBe("unsaved draft")
    expect(lifecycle.mount).toHaveBeenCalledOnce()
    expect(lifecycle.unmount).not.toHaveBeenCalled()
  }
  for (const label of ["打开控制台", "问题 0", "打开控制台", "关闭控制台"]) {
    fireEvent.click(screen.getByRole("button", { name: label }))
    unchanged()
    act(() => vi.advanceTimersByTime(500))
    fireEvent.pointerDown(minimap, { button: 0, pointerId: 1 })
    fireEvent.pointerUp(minimap, { button: 0, pointerId: 1 })
    fireEvent.click(minimap)
    unchanged()
  }
})
