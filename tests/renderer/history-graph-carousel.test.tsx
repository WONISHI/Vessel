import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { GitHistoryList } from "@/pages/git/components/git-history-list"
import GitHistoryDiagram from "@/pages/git/components/git-history-diagram"
import { getGitViewState } from "@/pages/git/view-state"
import type { GitPageModel } from "@/pages/git/hooks/use-git-page"

vi.mock("@/pages/git/components/git-history-default", () => ({ DefaultGitHistoryGraph: () => <div data-testid="original-graph">原有提交树</div> }))
vi.mock("@/pages/git/components/history-gitgraph-react", () => ({
  default: ({ commits }: { commits: { hash: string }[] }) => (
    <svg aria-label="Gitgraph 测试绘图" data-count={commits.length}>
      {commits.map(commit => <circle key={commit.hash} data-commit-hash={commit.hash} />)}
    </svg>
  )
}))
vi.mock("@/pages/git/components/history-mermaid", () => ({
  default: ({ commits }: { commits: { hash: string }[] }) => (
    <svg aria-label="Mermaid 测试绘图">
      {commits.map(commit => <circle key={commit.hash} data-commit-hash={commit.hash} />)}
    </svg>
  )
}))
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  )
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const model = () =>
  ({
    repoPath: `/history-style/${crypto.randomUUID()}`,
    branches: { current: "master", remote: [], local: [] },
    commits: ["first", "second"].map((hash) => ({ hash, shortHash: hash, message: `提交 ${hash}`, author: "Test", date: "2026/12/4", refs: [], parents: [] })),
    selectedCommitIndex: 0,
    setSelectedCommitIndex: vi.fn(),
    historyScope: "all",
    setHistoryScope: vi.fn(),
    branchCommitTotal: 2,
    commitTotal: 2,
    branchSyncedTotal: 2,
    aheadCount: 0,
    behindCount: 0,
    loadMoreHistory: vi.fn(),
    copyToClipboard: vi.fn()
  }) as unknown as GitPageModel

it("lazily appends Mermaid history near the horizontal boundary", async () => {
  const g = model()
  g.commits = Array.from({ length: 45 }, (_, index) => ({ ...g.commits[0], hash: `commit-${index}` }))
  g.commitTotal = 100
  const view = render(<GitHistoryDiagram g={g} kind="mermaid" />)
  const svg = await screen.findByLabelText("Mermaid 测试绘图")
  expect(svg.querySelectorAll("[data-commit-hash]").length).toBe(20)
  expect(screen.queryByRole("button", { name: "下一页" })).toBeNull()
  const viewport = view.container.querySelector(".history-diagram-graph")!
  Object.defineProperties(viewport, { clientWidth: { value: 600 }, scrollWidth: { value: 1800 }, scrollLeft: { value: 1000, writable: true } })
  fireEvent.scroll(viewport)
  expect(svg.querySelectorAll("[data-commit-hash]").length).toBe(40)
  expect(g.loadMoreHistory).not.toHaveBeenCalled()
  fireEvent.scroll(viewport)
  expect(svg.querySelectorAll("[data-commit-hash]").length).toBe(45)
  fireEvent.scroll(viewport)
  expect(g.loadMoreHistory).toHaveBeenCalledOnce()
})

it("appends cached Gitgraph commits near the bottom before fetching more, without page buttons", async () => {
  const observed: { callback: IntersectionObserverCallback; root: Element | Document | null; element?: Element }[] = []
  vi.stubGlobal("IntersectionObserver", class {
    record: typeof observed[number]
    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit) { this.record = { callback, root: options.root ?? null }; observed.push(this.record) }
    observe(element: Element) { this.record.element = element }
    disconnect = vi.fn()
  })
  const g = model()
  g.commits = Array.from({ length: 125 }, (_, index) => ({ ...g.commits[0], hash: `commit-${index}` }))
  g.commitTotal = 300
  const view = render(<GitHistoryDiagram g={g} kind="gitgraph" />)
  const svg = await screen.findByLabelText("Gitgraph 测试绘图")
  expect(svg.getAttribute("data-count")).toBe("120")
  expect(screen.queryByRole("button", { name: "下一页" })).toBeNull()
  expect(observed.at(-1)!.root).toBe(view.container.querySelector("[data-radix-scroll-area-viewport]"))
  expect(view.container.querySelector(".history-diagram-table-scroll[data-vessel-scroll='area']")).toBeTruthy()
  expect(view.container.querySelector('[data-orientation="horizontal"]')).toBeNull()
  const intersect = () => act(() => observed.at(-1)!.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver))
  intersect()
  expect(svg.getAttribute("data-count")).toBe("125")
  expect(g.loadMoreHistory).not.toHaveBeenCalled()
  expect(svg.querySelector('[data-commit-hash="commit-0"]')).toBeTruthy()
  intersect()
  expect(g.loadMoreHistory).toHaveBeenCalledOnce()
  g.commits = [...g.commits, ...Array.from({ length: 150 }, (_, index) => ({ ...g.commits[0], hash: `older-${index}` }))]
  view.rerender(<GitHistoryDiagram g={g} kind="gitgraph" />)
  expect(svg.getAttribute("data-count")).toBe("275")
  expect(svg.querySelector('[data-commit-hash="commit-0"]')).toBeTruthy()
  expect(g.setSelectedCommitIndex).not.toHaveBeenCalled()
})

it("cycles three styles without arrow buttons, keeps actions, and restores per-repository style", async () => {
  const g = model()
  const view = render(<GitHistoryList g={g} />)
  expect(screen.getByTestId("original-graph")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Previous slide" })).toBeNull()
  expect(screen.queryByRole("button", { name: "Next slide" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "切换提交树样式：默认" }))
  await screen.findByLabelText("Gitgraph 测试绘图")
  expect(getGitViewState(g.repoPath).historyGraphStyle).toBe("gitgraph")
  const slide = screen.getByRole("group", { name: "Gitgraph React" })
  expect(slide.querySelector(".history-diagram-list")).toBeNull()
  fireEvent.click(slide.querySelector('[data-commit-hash="second"]')!)
  expect(g.setSelectedCommitIndex).toHaveBeenCalledWith(1)
  fireEvent.contextMenu(slide.querySelector('[data-commit-hash="second"]')!)
  fireEvent.click(await screen.findByText("复制提交 SHA-1"))
  expect(g.copyToClipboard).toHaveBeenCalledWith("second", "提交 SHA-1")
  fireEvent.click(screen.getByRole("button", { name: "切换提交树样式：Gitgraph React" }))
  await screen.findByLabelText("Mermaid 测试绘图")
  await waitFor(() => expect(screen.queryByLabelText("Gitgraph 测试绘图")).toBeNull(), { timeout: 1500 })
  view.unmount()
  const restored = render(<GitHistoryList g={g} />)
  expect(screen.getByRole("button", { name: "切换提交树样式：横向提交树" })).toBeTruthy()
  expect(screen.queryByTestId("original-graph")).toBeNull()
  act(() => {
    restored.rerender(<GitHistoryList g={{ ...g, repoPath: g.repoPath + "/other" }} />)
  })
  expect(screen.getByRole("button", { name: "切换提交树样式：默认" })).toBeTruthy()
})
