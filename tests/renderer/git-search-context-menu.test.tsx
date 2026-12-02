import type { PropsWithChildren } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { GitSearchPanel } from "@/pages/git/components/git-search-panel"

vi.mock("@/components/ui/resizable-panels", () => ({ ResizablePanel: ({ children }: PropsWithChildren) => <div>{children}</div>, ResizablePanelGroup: ({ children }: PropsWithChildren) => <div>{children}</div>, ResizableHandle: () => null }))
vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: ({ children }: PropsWithChildren) => <div>{children}</div>, ScrollBar: () => null }))
vi.mock("@/pages/git/components/git-commit-files", () => ({ GitCommitFiles: () => null }))
vi.mock("@/pages/git/components/diff-viewer", () => ({ DiffViewer: () => null }))
vi.mock("@/pages/git/components/git-search-date", () => ({ GitSearchDate: () => null }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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
