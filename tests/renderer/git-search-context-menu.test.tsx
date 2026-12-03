import type { PropsWithChildren } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { GitSearchPanel } from "@/pages/git/components/git-search-panel"

vi.mock("@/components/ui/resizable-panels", () => ({ ResizablePanel: ({ children }: PropsWithChildren) => <div>{children}</div>, ResizablePanelGroup: ({ children }: PropsWithChildren) => <div>{children}</div>, ResizableHandle: () => null }))
vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: ({ children }: PropsWithChildren) => <div>{children}</div>, ScrollBar: () => null }))
vi.mock("@/pages/git/components/git-commit-files", () => ({ GitCommitFiles: () => null }))
vi.mock("@/pages/git/components/diff-viewer", () => ({ DiffViewer: () => null }))
vi.mock("@/pages/git/components/git-search-date", () => ({ GitSearchDate: ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => <input aria-label={label} value={value} onChange={event => onChange(event.target.value)} /> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("restores search filters and the selected result after leaving the view, with repository isolation", async () => {
  const commits = [1, 2].map(index => ({ hash: `match-${index}`, shortHash: `m${index}`, message: `Matching commit ${index}`, author: "Author", date: "2026-12-02", refs: [] }))
  const searchCommits = vi.fn().mockResolvedValue({ commits, hasMore: false })
  const getCommitDetail = vi.fn(async (_repo, hash) => ({ ...commits.find(commit => commit.hash === hash), files: [] }))
  vi.stubGlobal("electronAPI", { git: { searchCommits, getCommitDetail } })
  const g = { repoPath: "/search-return/" + crypto.randomUUID(), commits: [], branches: { local: ["main"], remote: [], current: "main" }, unpushedHashes: new Set() }
  const first = render(<GitSearchPanel g={g as any} />)
  fireEvent.change(screen.getByRole("textbox", { name: "搜索 Git 提交" }), { target: { value: "Matching" } })
  fireEvent.change(screen.getByRole("textbox", { name: "搜索起始日期" }), { target: { value: "2020-01-01" } })
  fireEvent.change(screen.getByRole("textbox", { name: "搜索结束日期" }), { target: { value: "2026-11-30" } })
  fireEvent.click(await screen.findByRole("button", { name: /Matching commit 2/ }))
  await waitFor(() => expect(getCommitDetail).toHaveBeenLastCalledWith(g.repoPath, "match-2"))
  first.unmount()
  const other = render(<GitSearchPanel g={{ ...g, repoPath: g.repoPath + "/other" } as any} />)
  expect(screen.getByRole("textbox", { name: "搜索 Git 提交" })).toHaveProperty("value", "")
  other.unmount()
  render(<GitSearchPanel g={g as any} />)
  expect(screen.getByRole("textbox", { name: "搜索 Git 提交" })).toHaveProperty("value", "Matching")
  expect(screen.getByRole("textbox", { name: "搜索起始日期" })).toHaveProperty("value", "2020-01-01")
  expect(screen.getByRole("textbox", { name: "搜索结束日期" })).toHaveProperty("value", "2026-11-30")
  const row = await screen.findByRole("button", { name: /Matching commit 2/ })
  expect(row.getAttribute("aria-pressed")).toBe("true")
  expect(searchCommits).toHaveBeenLastCalledWith(g.repoPath, expect.objectContaining({ query: "Matching", field: "message", from: "2020-01-01", to: "2026-11-30" }))
})

it("restores loaded search pages so the selected older result remains visible", async () => {
  const commits = Array.from({ length: 101 }, (_, index) => ({ hash: `paged-${index}`, shortHash: `p${index}`, message: `Paged commit ${index}`, author: "Author", date: "2026-12-02", refs: [] }))
  const searchCommits = vi.fn(async (_repo, { skip = 0 }) => ({ commits: commits.slice(skip, skip + 100), hasMore: skip === 0 }))
  vi.stubGlobal("electronAPI", { git: { searchCommits, getCommitDetail: vi.fn(async (_repo, hash) => ({ hash, files: [] })) } })
  const g = { repoPath: "/paged-search-return/" + crypto.randomUUID(), commits: [], branches: { local: [], remote: [], current: "main" }, unpushedHashes: new Set() }
  const first = render(<GitSearchPanel g={g as any} />)
  fireEvent.change(screen.getByRole("textbox", { name: "搜索 Git 提交" }), { target: { value: "Paged" } })
  fireEvent.click(await screen.findByRole("button", { name: "加载更多" }))
  fireEvent.click(await screen.findByRole("button", { name: /Paged commit 100/ }))
  first.unmount()
  render(<GitSearchPanel g={g as any} />)
  expect((await screen.findByRole("button", { name: /Paged commit 100/ })).getAttribute("aria-pressed")).toBe("true")
  expect(searchCommits).toHaveBeenLastCalledWith(g.repoPath, expect.objectContaining({ skip: 100 }))
})

it("opens the history commit menu on a search result and copies that commit instead of the history selection", async () => {
  const commit = { hash: "older-hash", shortHash: "older", message: "Matching older commit", author: "Author", date: "2026-12-02", refs: [] }
  const copyToClipboard = vi.fn()
  const getCommitDetail = vi.fn().mockResolvedValue({ ...commit, files: [] })
  vi.stubGlobal("electronAPI", { git: { searchCommits: vi.fn().mockResolvedValue({ commits: [commit], hasMore: false }), getCommitDetail } })
  const g = { repoPath: "/repo", commits: [{ ...commit, hash: "head-hash", refs: ["HEAD -> main"] }], branches: { local: ["main"], remote: ["origin/main"], current: "main" }, unpushedHashes: new Set(), copyToClipboard }
  render(<GitSearchPanel g={g as any} />)
  fireEvent.change(screen.getByRole("textbox", { name: "搜索 Git 提交" }), { target: { value: "Matching" } })
  const row = await screen.findByRole("button", { name: /Matching older commit/ })
  fireEvent.contextMenu(row, { clientX: 100, clientY: 100 })
  expect(await screen.findByRole("menuitem", { name: /检出此提交 \(older\)/ })).toBeTruthy()
  expect(screen.getByRole("menuitem", { name: "在此处创建分支…" })).toBeTruthy()
  expect(screen.getByRole("menuitem", { name: "在此处创建标签…" })).toBeTruthy()
  expect(screen.getByRole("menuitem", { name: "打开远程仓库" })).toBeTruthy()
  expect(screen.queryByText("撤销最后一次提交…")).toBeNull()
  fireEvent.click(screen.getByRole("menuitem", { name: "复制提交 SHA-1" }))
  await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith("older-hash", "提交 SHA-1"))
})
