import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { CodeDiagnostic, ProjectDiagnosticsResult } from "@vessel/type"
import { afterEach, expect, it, vi } from "vitest"
import { documentSession } from "@/components/core/canvas/session/document-session"
import { revealPendingCodeLocation } from "@/components/core/canvas/variants/code/search-bridge"
import FileTreeItem from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/file-tree-item"
import { ProjectProblemsPanel } from "@/components/workspace/components/layout-main/project-problems-panel"
import { WorkspaceContext, type WorkspaceContextType } from "@/components/workspace/types/workspace"
import { GitDecorationScope } from "@/features/file-icons/state"
import { refreshGitDecorations } from "@/features/git-decorations"
import { ProjectDiagnosticsContext } from "@/features/project-diagnostics/context"
import { ProjectDiagnosticsProvider } from "@/features/project-diagnostics/provider"
import { ProjectDiagnosticsStore } from "@/features/project-diagnostics/store"
import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"

const root = "/project"
const path = `${root}/src/Audit.vue`
const error: CodeDiagnostic = { message: "Argument may be undefined", code: 2345, severity: "error", startLineNumber: 36, startColumn: 19, endLineNumber: 36, endColumn: 26 }
const errors: ProjectDiagnosticsResult = { files: [{ path, diagnostics: [error] }], configurationErrors: [] }
const empty: ProjectDiagnosticsResult = { files: [], configurationErrors: [] }

it("pauses scans in hidden projects and refreshes when returning", async () => {
  vi.useFakeTimers()
  const getProjectDiagnostics = vi.fn().mockResolvedValue(empty)
  vi.stubGlobal("electronAPI", { getProjectDiagnostics })
  const content = (visible: boolean) => <WorkspaceVisible.Provider value={visible}><ProjectDiagnosticsProvider root={root}><span>project</span></ProjectDiagnosticsProvider></WorkspaceVisible.Provider>
  const view = render(content(false))
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(getProjectDiagnostics).not.toHaveBeenCalled()
  view.rerender(content(true))
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(getProjectDiagnostics).toHaveBeenCalledOnce()
  view.rerender(content(false))
  act(() => window.dispatchEvent(new CustomEvent("vessel:files-changed", { detail: [{ type: "update", path }] })))
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(getProjectDiagnostics).toHaveBeenCalledOnce()
  view.rerender(content(true))
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(getProjectDiagnostics).toHaveBeenCalledTimes(2)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  delete documentSession(path).draft
})

it("shows unopened results in the tree and opens their exact source location from Problems", async () => {
  const getProjectDiagnostics = vi.fn().mockResolvedValue(errors)
  vi.stubGlobal("electronAPI", { getProjectDiagnostics })
  const openWorkspaceFile = vi.fn()
  const context = { workspace: { path: root, name: "project", files: [] }, openWorkspaceFile } as unknown as WorkspaceContextType
  render(<WorkspaceContext.Provider value={context}>
    <ProjectDiagnosticsProvider root={root}>
      <FileTreeItem rootPath={root} node={{ type: "directory", path: `${root}/src`, name: "src" }} expanded selected={false} onActivate={vi.fn()} />
      <FileTreeItem rootPath={root} node={{ type: "file", path, name: "Audit.vue" }} expanded={false} selected={false} onActivate={vi.fn()} />
      <ProjectProblemsPanel onClose={vi.fn()} />
    </ProjectDiagnosticsProvider>
  </WorkspaceContext.Provider>)
  fireEvent.click(screen.getByRole("button", { name: "检查项目" }))
  const problem = await screen.findByRole("button", { name: /Argument may be undefined/ })
  expect(screen.getByLabelText("包含有标记的文件")).toBeTruthy()
  expect(screen.getByLabelText("1 个问题").textContent).toBe("1")
  expect(getProjectDiagnostics).toHaveBeenCalledWith({ root, path: undefined, documents: [] })
  fireEvent.click(problem)
  expect(openWorkspaceFile).toHaveBeenCalledWith({ path, name: "Audit.vue", type: "file" })
  const editor = { setPosition: vi.fn(), revealLineInCenter: vi.fn(), focus: vi.fn() }
  revealPendingCodeLocation(path, editor)
  expect(editor.setPosition).toHaveBeenCalledWith({ lineNumber: 36, column: 19 })
  act(() => window.dispatchEvent(new CustomEvent("vessel:files-changed", { detail: [{ type: "delete", path }] })))
  expect(screen.queryByRole("button", { name: /Argument may be undefined/ })).toBeNull()
  expect(screen.queryByLabelText("1 个问题")).toBeNull()
})

it("combines Git and problems in one aligned tree decoration, weighted by severity", async () => {
  const warningFile = `${root}/warnings/example.ts`
  const warning = { ...error, severity: "warning" } as const
  const getGitDecorations = vi.fn().mockResolvedValue({ entries: [
    { path, code: "M" },
    { path: `${root}/git/z.ts`, code: "M" },
    { path: `${root}/git/a.ts`, code: "U" },
    { path: `${root}/deleted/file.ts`, code: "D" },
    { path: warningFile, code: "A" }
  ] })
  const getProjectDiagnostics = vi.fn().mockResolvedValue({ files: [
    { path, diagnostics: [error, warning, { ...error, severity: "info" }] },
    { path: warningFile, diagnostics: Array.from({ length: 10 }, () => warning) }
  ], configurationErrors: [] })
  vi.stubGlobal("electronAPI", { getGitDecorations, getProjectDiagnostics })
  const store = new ProjectDiagnosticsStore(root)
  const treeNodes = [
    { type: "directory", path: `${root}/src`, name: "src" },
    { type: "directory", path: `${root}/warnings`, name: "warnings" },
    { type: "directory", path: `${root}/git`, name: "git" },
    { type: "directory", path: `${root}/deleted`, name: "deleted" },
    { type: "file", path, name: "Audit.vue" },
    { type: "file", path: warningFile, name: "example.ts" }
  ] as const
  await refreshGitDecorations(root)
  render(<ProjectDiagnosticsContext.Provider value={store}>
    <GitDecorationScope.Provider value>
      {treeNodes.map(node => <FileTreeItem key={node.path} node={node} rootPath={root} expanded selected={false} onActivate={vi.fn()} />)}
    </GitDecorationScope.Provider>
  </ProjectDiagnosticsContext.Provider>)
  await act(() => store.scan())

  const badge = (name: string) => {
    const badges = screen.getByRole("button", { name: new RegExp(name) }).querySelectorAll<HTMLElement>("[data-tree-status]")
    expect(badges).toHaveLength(1)
    return badges[0]
  }
  const src = badge("^src")
  const warnings = badge("^warnings")
  const git = badge("^git")
  expect([src, warnings, git].map(element => element.querySelectorAll("span").length)).toEqual([1, 1, 1])
  expect(src.classList.contains("text-red-600")).toBe(true)
  expect(warnings.classList.contains("text-amber-700")).toBe(true)
  expect(git.dataset.gitStatus).toBe("U")
  expect([src, warnings, git].every(element => element.classList.contains("justify-end") && element.classList.contains("pr-2"))).toBe(true)
  expect(badge("Audit.vue").textContent).toBe("2, M")
  expect(badge("example.ts").textContent).toBe("9+, A")
  expect(screen.getByRole("button", { name: "deleted" }).querySelector("[data-tree-status]")).toBeNull()
})

it("keeps a newer unsaved result when an older project scan returns", async () => {
  vi.useFakeTimers()
  let finishScan!: (result: ProjectDiagnosticsResult) => void
  const getProjectDiagnostics = vi.fn()
    .mockResolvedValueOnce(errors)
    .mockReturnValueOnce(new Promise(resolve => { finishScan = resolve }))
    .mockResolvedValueOnce(empty)
  vi.stubGlobal("electronAPI", { getProjectDiagnostics })
  const store = new ProjectDiagnosticsStore(root)
  await store.scan()
  expect(store.getDecoration(path)?.count).toBe(1)
  const scan = store.scan()
  store.checkFile(path, "fixed in Monaco", vi.fn())
  await vi.advanceTimersByTimeAsync(600)
  finishScan(errors)
  await scan
  expect(getProjectDiagnostics).toHaveBeenLastCalledWith({ root, path, documents: [{ path, content: "fixed in Monaco" }] })
  expect(store.getDecoration(path)).toBeUndefined()
  expect(store.getDecoration(`${root}/src`)).toBeUndefined()
})

it("checks unopened files automatically, batches changes and cancels work on unmount", async () => {
  vi.useFakeTimers()
  const getProjectDiagnostics = vi.fn().mockResolvedValue(errors)
  vi.stubGlobal("electronAPI", { getProjectDiagnostics })
  const view = render(<ProjectDiagnosticsProvider root={root}><span>project</span></ProjectDiagnosticsProvider>)
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(getProjectDiagnostics).toHaveBeenCalledExactlyOnceWith({ root, path: undefined, documents: [] })
  const change = (path: string) => window.dispatchEvent(new CustomEvent("vessel:files-changed", { detail: [{ type: "update", path }] }))
  act(() => { change(`${root}/src/Other.vue`); change(`${root}/src/Dependency.ts`) })
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(getProjectDiagnostics).toHaveBeenCalledTimes(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(28500) })
  expect(getProjectDiagnostics).toHaveBeenCalledTimes(2)
  act(() => { change(`${root}/node_modules/a/index.ts`); change("/other/src/file.ts") })
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(getProjectDiagnostics).toHaveBeenCalledTimes(2)
  act(() => change(path))
  view.unmount()
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(getProjectDiagnostics).toHaveBeenCalledTimes(2)
})

it("runs another background check when files change during an ongoing scan", async () => {
  vi.useFakeTimers()
  let finish!: (result: ProjectDiagnosticsResult) => void
  const getProjectDiagnostics = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(empty)
  vi.stubGlobal("electronAPI", { getProjectDiagnostics })
  render(<ProjectDiagnosticsProvider root={root}><span>project</span></ProjectDiagnosticsProvider>)
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  act(() => window.dispatchEvent(new CustomEvent("vessel:files-changed", { detail: [{ type: "update", path }] })))
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(getProjectDiagnostics).toHaveBeenCalledTimes(1)
  await act(async () => { finish(errors) })
  await act(async () => { await vi.advanceTimersByTimeAsync(28500) })
  expect(getProjectDiagnostics).toHaveBeenCalledTimes(2)
})

it("retains unchanged decoration objects so unchanged tree rows do not rerender", async () => {
  vi.stubGlobal("electronAPI", { getProjectDiagnostics: vi.fn().mockResolvedValue(errors) })
  const store = new ProjectDiagnosticsStore(root)
  await store.scan()
  const file = store.getDecoration(path), directory = store.getDecoration(`${root}/src`)
  await store.scan()
  expect(store.getDecoration(path)).toBe(file)
  expect(store.getDecoration(`${root}/src`)).toBe(directory)
})
