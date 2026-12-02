import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import GitGraphCanvas from "@/pages/git/components/git-graph-canvas"
vi.mock("@/pages/git/components/diff-viewer", () => ({ DiffViewer: ({ diffText }: any) => <pre>{diffText}</pre> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const commit = (hash: string, parents: string[]) => ({ hash, parents, message: `Commit ${hash}`, author: "Author", email: "author@test.com", date: "2026-12-01T10:00:00Z", timestamp: 1, refs: [] })
it("reads the owning project, paginates history and shows the selected commit's file diff", async () => {
  const getLog = vi.fn().mockResolvedValueOnce([commit("aaa", ["bbb"]), commit("bbb", ["ccc"])]).mockResolvedValueOnce([commit("ccc", [])])
  const getDiff = vi.fn(async () => ({ diff: "selected commit diff" }))
  vi.stubGlobal("electronAPI", { git: { isRepo: vi.fn(async () => true), getLog, getLogCount: vi.fn(async () => 3), getBranches: vi.fn(async () => ({ current: "main" })),
    getCommitDetail: vi.fn(async () => ({ ...commit("aaa", ["bbb"]), files: [{ path: "file.ts", additions: 1, deletions: 0 }] })), getDiff } })
  render(<GitGraphCanvas root="/owning-project" />)
  await screen.findByText("Commit aaa")
  expect(getLog).toHaveBeenCalledWith("/owning-project", 200, 0, true)
  fireEvent.click(screen.getByRole("button", { name: "加载更多提交" }))
  await screen.findByText("Commit ccc")
  expect(getLog).toHaveBeenLastCalledWith("/owning-project", 200, 2, true)
  fireEvent.click(screen.getByText("Commit aaa"))
  fireEvent.click(await screen.findByText("file.ts"))
  await screen.findByText("selected commit diff")
  expect(getDiff).toHaveBeenCalledWith("/owning-project", "file.ts", false, "aaa")
  await waitFor(() => expect(screen.getByText("3 / 3 条提交")).toBeTruthy())
})
it("shows a clear empty state outside a Git repository", async () => {
  const getLog = vi.fn()
  vi.stubGlobal("electronAPI", { git: { isRepo: vi.fn(async () => false), getLog } })
  render(<GitGraphCanvas root="/not-a-repo" />)
  await screen.findByText("当前项目不是 Git 仓库")
  expect(getLog).not.toHaveBeenCalled()
})
