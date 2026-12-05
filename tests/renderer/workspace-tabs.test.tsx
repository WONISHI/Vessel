import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useWorkspaceController } from "@/components/workspace/hooks/useWorkspaceController"
import { useOpenSearchFiles } from "@/pages/search/use-open-search-files"
import { webcrypto } from "node:crypto"
const navigate = vi.hoisted(() => vi.fn())
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }))

afterEach(cleanup)
beforeEach(() => {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true })
  window.electronAPI = { getAppState: vi.fn().mockResolvedValue(null), setAppState: vi.fn().mockResolvedValue(undefined), getWorkspaceSession: vi.fn().mockResolvedValue(null), setWorkspaceSession: vi.fn().mockResolvedValue(undefined) } as unknown as Window["electronAPI"]
})
it("closes several tabs atomically and returns home when all are closed", () => {
  const { result } = renderHook(() => useWorkspaceController({ name: "test", path: "/test", files: [] }))
  for (const name of ["a.md", "b.md", "c.md"]) {
    act(() => result.current.openWorkspaceFile({ name, path: "/test/" + name, type: "file" }))
  }
  act(() => result.current.closeWorkspaceFiles(["/test/a.md", "/test/b.md"]))
  expect(result.current.openFiles.map((file) => file.name)).toEqual(["c.md"])
  expect(result.current.activeFilePath).toBe("/test/c.md")
  act(() => result.current.closeWorkspaceFiles(["/test/c.md"]))
  expect(result.current.openFiles).toEqual([])
  expect(result.current.activeFilePath).toBe("")
  expect(navigate).toHaveBeenLastCalledWith("/editor")
})

it("provides all open tabs to search even when the workspace is inactive and editors are evicted", async () => {
  const workspace = { name: "test", path: "/test", files: [] }
  const controller = renderHook(() => useWorkspaceController(workspace, undefined, "workspace", false, false))
  await waitFor(() => expect(window.electronAPI.setAppState).toHaveBeenCalled())
  for (let i = 0; i < 5; i++) act(() => controller.result.current.openWorkspaceFile({ name: `${i}.ts`, path: `/test/${i}.ts` }))
  navigate.mockClear()
  const search = renderHook(({ root }) => useOpenSearchFiles(root), { initialProps: { root: "/test" } })
  expect(search.result.current).toEqual(["/test/0.ts", "/test/1.ts", "/test/2.ts", "/test/3.ts", "/test/4.ts"])
  expect(navigate).not.toHaveBeenCalled()
  act(() => controller.result.current.closeWorkspaceFile("/test/1.ts"))
  expect(search.result.current).not.toContain("/test/1.ts")
  search.rerender({ root: "/other" })
  expect(search.result.current).toEqual([])
  search.rerender({ root: "/test" })
  expect(search.result.current).toHaveLength(4)
})

it("restores file order and selection before saving, and restores after remount", async () => {
  const files = [
    { name: "a.md", path: "/test/a.md" },
    { name: "photo.webp", path: "/test/photo.webp" }
  ]
  let saved = { files, active: files[1].path }
  let release!: (value: typeof saved) => void
  vi.mocked(window.electronAPI.getWorkspaceSession).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve
      })
  )
  vi.mocked(window.electronAPI.setWorkspaceSession).mockImplementation(async (key, value) => {
    if (key.startsWith("workspace-tabs:")) saved = value as typeof saved
  })
  const first = renderHook(() => useWorkspaceController({ name: "test", path: "/test", files: [] }))
  await waitFor(() => expect(release).toBeDefined())
  expect(window.electronAPI.setAppState).not.toHaveBeenCalled()
  await act(async () => release(saved))
  await waitFor(() => expect(first.result.current.openFiles).toEqual(files))
  expect(first.result.current.activeFilePath).toBe(files[1].path)
  act(() => first.result.current.closeWorkspaceFile(files[0].path))
  await waitFor(() => expect(saved.files).toHaveLength(1))
  first.unmount()
  vi.mocked(window.electronAPI.getWorkspaceSession).mockResolvedValue(saved)
  const next = renderHook(() => useWorkspaceController({ name: "test", path: "/test", files: [] }))
  await waitFor(() => expect(next.result.current.openFiles.map((file) => file.name)).toEqual(["photo.webp"]))
  expect(next.result.current.activeFilePath).toBe(files[1].path)
  next.unmount()
})

it("provides current workspace tabs and navigation to the file finder but excludes preview workspaces", () => {
  const { result } = renderHook(() => useWorkspaceController({ name: "test", path: "/test", files: [] }))
  renderHook(() => useWorkspaceController({ name: "preview", path: "/preview", files: [] }, undefined, "resources", true))
  act(() => result.current.openWorkspaceFile({ name: "a.md", path: "/test/a.md", type: "file" }))
  const receive = vi.fn()
  act(() => window.dispatchEvent(new CustomEvent("vessel:request-workspace-files", { detail: receive })))
  expect(receive).toHaveBeenCalledTimes(1)
  const snapshot = receive.mock.calls[0][0]
  expect(snapshot.root).toBe("/test")
  expect(snapshot.files.map((file: { path: string }) => file.path)).toEqual(["/test/a.md"])
  act(() => snapshot.openFile({ name: "b.md", path: "/test/b.md", type: "file" }))
  expect(result.current.activeFilePath).toBe("/test/b.md")
})

it("restores the resource tree without scanning for moved editor tabs", async () => {
  const file = { name: "moved.md", path: "/project/moved.md" }
  vi.mocked(window.electronAPI.getWorkspaceSession).mockResolvedValue({ files: [file], active: file.path, expanded: ["/project/src"] })
  const recover = vi.fn(() => new Promise(() => {}))
  window.electronAPI.restoreWorkspaceTabs = recover as any
  const { result } = renderHook(() => useWorkspaceController({ name: "project", path: "/project", files: [] }, undefined, "resources", true))
  await waitFor(() => expect(result.current.activeFilePath).toBe(file.path))
  expect(result.current.expandedFolders).toEqual(["/project/src"])
  expect(recover).not.toHaveBeenCalled()
  expect(window.electronAPI.setAppState).not.toHaveBeenCalled()
})

it("keeps saving open tabs when saving the recent-workspace pointer fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  const note = { name: "a.md", path: "/test/a.md" }
  vi.mocked(window.electronAPI.getWorkspaceSession).mockResolvedValue({ files: [note], active: note.path, expanded: [] })
  vi.mocked(window.electronAPI.setAppState).mockRejectedValue(new Error("recent-workspace write failed"))
  try {
    const { result } = renderHook(() => useWorkspaceController({ name: "test", path: "/test", files: [] }))
    await waitFor(() => expect(result.current.activeFilePath).toBe(note.path))
    const next = { name: "b.md", path: "/test/b.md" }
    act(() => result.current.openWorkspaceFile(next))
    await waitFor(() => expect(window.electronAPI.setWorkspaceSession).toHaveBeenLastCalledWith(expect.stringMatching(/^workspace-tabs:/), {
      files: [note, next], active: next.path, expanded: []
    }))
  } finally { log.mockRestore() }
})

it("restores directories and saves toggles through the local store without database writes", async () => {
  vi.mocked(window.electronAPI.getWorkspaceSession).mockResolvedValue({ files: [], active: "", expanded: ["/test/old"] })
  const { result, unmount } = renderHook(() => useWorkspaceController({ name: "test", path: "/test", files: [] }))
  await waitFor(() => expect(result.current.expandedFolders).toEqual(["/test/old"]))
  await waitFor(() => expect(window.electronAPI.setWorkspaceSession).toHaveBeenCalled())
  vi.mocked(window.electronAPI.setAppState).mockClear()
  act(() => result.current.setDirectoryExpanded("/test/src", true))
  expect(result.current.expandedFolders).toEqual(["/test/old", "/test/src"])
  unmount()
  expect(window.electronAPI.setWorkspaceSession).toHaveBeenLastCalledWith(expect.stringMatching(/^workspace-tabs:/), { files: [], active: "", expanded: ["/test/old", "/test/src"] })
  expect(window.electronAPI.setAppState).not.toHaveBeenCalled()
})

it("restores expanded directories before slow missing-tab recovery finishes", async () => {
  vi.mocked(window.electronAPI.getWorkspaceSession).mockResolvedValue({ files: [{ name: "missing.ts", path: "/test/missing.ts" }], active: "/test/missing.ts", expanded: ["/test/src"] })
  let finish!: (value: Record<string, string | null>) => void
  window.electronAPI.restoreWorkspaceTabs = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const { result } = renderHook(() => useWorkspaceController({ name: "test", path: "/test", files: [] }))
  await waitFor(() => expect(result.current.expandedFolders).toEqual(["/test/src"]))
  expect(window.electronAPI.setWorkspaceSession).not.toHaveBeenCalled()
  await act(async () => finish({ "/test/missing.ts": null }))
  expect(result.current.openFiles).toEqual([])
})
