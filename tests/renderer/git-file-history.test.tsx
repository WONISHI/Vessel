import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useState, type PropsWithChildren } from "react"
import { GitFileHistoryPanel } from "@/pages/git/components/git-file-history-panel"
import { GitSidebarNav } from "@/pages/git/components/git-sidebar-nav"
import { useGitViewState } from "@/pages/git/view-state"
import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import type { GitFileHistoryCommit } from "@vessel/type/git"

vi.mock("@/components/ui/resizable-panels", () => ({ ResizablePanel: ({ children }: PropsWithChildren) => <div>{children}</div>, ResizablePanelGroup: ({ children }: PropsWithChildren) => <div>{children}</div>, ResizableHandle: () => <div role="separator" /> }))
vi.mock("@/pages/git/components/diff-viewer", () => ({ DiffViewer: ({ diffText }: { diffText: string }) => <pre aria-label="提交差异">{diffText}</pre> }))
vi.mock("@/pages/git/components/git-stash-history", () => ({ GitStashHistoryButton: () => null }))
const commit = (index: number, path = "src/index.vue"): GitFileHistoryCommit => ({ hash: `hash-${index}`, shortHash: `h${index}`, parents: [], author: `Author ${index}`, email: `author${index}@test.local`, timestamp: 1800000000000 - index * 1000, date: `2026/12/02 10:00:${String(index).padStart(2, "0")}`, message: `Commit ${index}`, refs: [], path, additions: 6, deletions: 1 })
let root = ""
const copyToClipboard = vi.fn()
beforeEach(() => {
  root = "/git-file-history-" + crypto.randomUUID()
  copyToClipboard.mockReset()
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  HTMLElement.prototype.scrollIntoView = vi.fn()
  window.electronAPI = {
    getSettings: vi.fn(async () => ({ resourceTreeStickyScroll: true })),
    getGitDecorations: vi.fn(async () => ({ entries: [{ path: root + "/src/index.vue", code: "M" }] })),
    readWorkspaceDirectory: vi.fn(async (_root, path) => path === root ? [{ name: "src", path: root + "/src", type: "directory" }, { name: "README.md", path: root + "/README.md", type: "file" }] : [{ name: "index.vue", path: root + "/src/index.vue", type: "file" }]),
    onFilesChanged: vi.fn(() => vi.fn()),
    git: { getFileHistory: vi.fn(async () => ({ commits: [commit(1), commit(2)], hasMore: false })), getDiff: vi.fn(async () => ({ diff: "+chosen change" })) },
  } as any
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
function Fixture() {
  const [tab, setActiveTab] = useGitViewState(root, "activeTab")
  const [away, setAway] = useState(false)
  const g = { repoPath: root, activeTab: tab, setActiveTab, branches: { local: [], remote: [], current: "main" }, stashes: [], branchCommitTotal: 0, copyToClipboard }
  return <><button onClick={() => setAway(value => !value)}>{away ? "返回 Git" : "其他页面"}</button>{!away && <><GitSidebarNav g={g as any} />{tab === "file-history" && <GitFileHistoryPanel g={g as any} />}</>}</>
}
async function openFileHistory(path = "index.vue") {
  fireEvent.click(await screen.findByRole("button", { name: "查看文件历史" }))
  if (path === "index.vue") {
    fireEvent.click((await screen.findByText("src")).closest("button")!)
    fireEvent.click((await screen.findByText("index.vue")).closest("button")!)
  } else fireEvent.click(await screen.findByRole("button", { name: path }))
}

it("uses resource-library tree rows and displays a file's commit table with metadata and +/- counts", async () => {
  render(<Fixture />)
  await openFileHistory()
  const table = await screen.findByRole("table", { name: "文件提交历史" })
  await within(table).findByText("Commit 1")
  expect(screen.getByRole("tree", { name: "工作区文件树" })).toBeTruthy()
  expect(screen.getByText("index.vue").closest("button")?.hasAttribute("data-workspace-tree-row")).toBe(true)
  expect(window.electronAPI.git.getFileHistory).toHaveBeenLastCalledWith(root, root + "/src/index.vue", 100, 0)
  expect(window.electronAPI.readWorkspaceDirectory).toHaveBeenCalledWith(root, root, expect.objectContaining({ respectGitIgnore: true }))
  expect(window.electronAPI.readWorkspaceDirectory).toHaveBeenCalledWith(root, root + "/src", expect.objectContaining({ respectGitIgnore: true }))
  expect(within(table).getAllByRole("columnheader").map(node => node.textContent)).toEqual(["提交时间", "Hash", "提交人", "提交信息", "增删行数"])
  const rows = within(table).getAllByRole("row").slice(1)
  expect(rows.map(row => within(row).getAllByRole("cell")[3].textContent)).toEqual(["Commit 1", "Commit 2"])
  expect(within(rows[0]).getByText("Author 1")).toBeTruthy()
  expect(within(rows[0]).getByText("+6")).toBeTruthy()
  expect(within(rows[0]).getByText("−1")).toBeTruthy()
  fireEvent.click(within(rows[0]).getByRole("button", { name: "h1" }))
  expect(copyToClipboard).toHaveBeenCalledWith("hash-1", "提交 SHA-1")
  fireEvent.click(rows[1])
  fireEvent.click(screen.getByRole("button", { name: "查看差异" }))
  expect(await screen.findByLabelText("提交差异")).toHaveProperty("textContent", "+chosen change")
  expect(window.electronAPI.git.getDiff).toHaveBeenLastCalledWith(root, "src/index.vue", false, "hash-2")
})

it("refreshes visible file-tree folders when .gitignore is edited", async () => {
  render(<Fixture />)
  await openFileHistory()
  await screen.findByText("Commit 1")
  const notify = vi.mocked(window.electronAPI.onFilesChanged).mock.calls.at(-1)![0]
  vi.mocked(window.electronAPI.readWorkspaceDirectory).mockClear()
  act(() => notify(root, [{ type: "update", path: root + "/src/.gitignore" }]))
  await waitFor(() => expect(window.electronAPI.readWorkspaceDirectory).toHaveBeenCalledWith(root, root, expect.objectContaining({ respectGitIgnore: true })))
  expect(window.electronAPI.readWorkspaceDirectory).toHaveBeenCalledWith(root, root + "/src", expect.objectContaining({ respectGitIgnore: true }))
})

it("preserves the file-history view, expanded folders and selected commit after returning to Git", async () => {
  render(<Fixture />)
  await openFileHistory()
  fireEvent.click((await screen.findByText("Commit 2")).closest("tr")!)
  fireEvent.click(screen.getByRole("button", { name: "其他页面" }))
  expect(screen.queryByRole("table", { name: "文件提交历史" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "返回 Git" }))
  const row = (await screen.findByText("Commit 2")).closest("tr")!
  expect(row.getAttribute("aria-selected")).toBe("true")
  expect(await screen.findByText("index.vue")).toBeTruthy()
  expect(screen.getByRole("button", { name: "查看文件历史" }).getAttribute("data-git-selected")).toBe("true")
})

it("hides the diff dialog when the cached Git activity is no longer visible", async () => {
  const page = (visible: boolean) => <WorkspaceVisible.Provider value={visible}><Fixture /></WorkspaceVisible.Provider>
  const view = render(page(true))
  await openFileHistory("README.md")
  await screen.findByText("Commit 1")
  fireEvent.click(screen.getByRole("button", { name: "查看差异" }))
  expect(await screen.findByRole("dialog")).toBeTruthy()
  view.rerender(page(false))
  expect(screen.queryByRole("dialog")).toBeNull()
})

it("ignores stale history when switching files and shows an empty state for uncommitted files", async () => {
  let finish!: (result: { commits: GitFileHistoryCommit[]; hasMore: boolean }) => void
  vi.mocked(window.electronAPI.git.getFileHistory).mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue({ commits: [], hasMore: false })
  render(<Fixture />)
  await openFileHistory()
  await waitFor(() => expect(finish).toBeTypeOf("function"))
  fireEvent.click(screen.getByRole("button", { name: "README.md" }))
  expect(await screen.findByText("此文件暂无提交记录（可能尚未提交）")).toBeTruthy()
  await act(async () => finish({ commits: [commit(5)], hasMore: false }))
  expect(screen.queryByText("Commit 5")).toBeNull()
})

it("pages file history and restores the loaded pages and selected older commit", async () => {
  const commits = Array.from({ length: 101 }, (_, index) => commit(index))
  vi.mocked(window.electronAPI.git.getFileHistory).mockImplementation(async (_root, _path, _limit, skip = 0) => ({ commits: commits.slice(skip, skip + 100), hasMore: skip === 0 }))
  render(<Fixture />)
  await openFileHistory()
  fireEvent.click(await screen.findByRole("button", { name: "加载更多" }))
  fireEvent.click((await screen.findByText("Commit 100")).closest("tr")!)
  fireEvent.click(screen.getByRole("button", { name: "其他页面" }))
  fireEvent.click(screen.getByRole("button", { name: "返回 Git" }))
  expect((await screen.findByText("Commit 100")).closest("tr")?.getAttribute("aria-selected")).toBe("true")
  expect(window.electronAPI.git.getFileHistory).toHaveBeenLastCalledWith(root, root + "/src/index.vue", 100, 100)
})

it("retries failed history reads and labels binary stats correctly", async () => {
  vi.mocked(window.electronAPI.git.getFileHistory).mockRejectedValueOnce(new Error("history unavailable")).mockResolvedValue({ commits: [{ ...commit(1), additions: null, deletions: null }], hasMore: false })
  render(<Fixture />)
  await openFileHistory("README.md")
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("history unavailable"))
  fireEvent.click(screen.getByRole("button", { name: "重试" }))
  expect(await screen.findByText("二进制")).toBeTruthy()
})
