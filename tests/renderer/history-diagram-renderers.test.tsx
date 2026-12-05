import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { GitCommitItem } from "@vessel/type"
import HistoryGitgraphReact from "@/pages/git/components/history-gitgraph-react"
import HistoryMermaid from "@/pages/git/components/history-mermaid"
import diagramStyles from "@/pages/git/components/history-diagram.css?raw"

const c = (hash: string, parents: string[] = [], refs: string[] = []): GitCommitItem => ({ hash, shortHash: hash, parents, refs, message: `提交 ${hash}`, author: "测试", email: "test@example.com", timestamp: 0, date: "2026/12/4" })
const commits = [c("merge", ["main", "side"], ["HEAD -> master"]), c("side", ["base"], ["tag: v1"]), c("main", ["base"]), c("base")]
beforeEach(() => {
  Object.defineProperty(SVGElement.prototype, "getBBox", { configurable: true, value: () => ({ x: 0, y: 0, width: 280, height: 30 }) })
  Object.defineProperty(SVGElement.prototype, "getComputedTextLength", { configurable: true, value: () => 120 })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("bounds metadata rows while scrolling a long graph without replacing its SVG", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
  const items = Array.from({ length: 300 }, (_, index) => c(`large-${index}`, index < 299 ? [`large-${index + 1}`] : []))
  const view = render(<div data-radix-scroll-area-viewport="" ref={node => {
    if (node) Object.defineProperty(node, "clientHeight", { configurable: true, value: 360 })
  }}><HistoryGitgraphReact commits={items} currentBranch="master" selectedHash={items[0].hash} dark={false} /></div>)
  await waitFor(() => expect(view.container.querySelector('[data-history-dot][data-commit-hash="large-299"]')).toBeTruthy())
  await waitFor(() => expect(view.container.querySelectorAll(".history-table-row").length).toBeLessThan(50))
  expect(view.container.querySelector('.history-table-row[data-commit-hash="large-100"]')).toBeNull()
  const svg = view.container.querySelector("svg")
  const viewport = view.container.firstElementChild as HTMLDivElement
  viewport.scrollTop = 3600
  fireEvent.scroll(viewport)
  await waitFor(() => expect(view.container.querySelector('.history-table-row[data-commit-hash="large-100"]')).toBeTruthy())
  expect(view.container.querySelectorAll(".history-table-row").length).toBeLessThan(50)
  expect(view.container.querySelector("svg")).toBe(svg)
})

it.each([false, true])("distinguishes outlined ordinary commits from merge dots even at the loaded boundary (dark=%s)", async dark => {
  const items = [c("merge-tip", ["ordinary", "outside-range"], ["HEAD -> master"]), { ...c("ordinary", ["base"]), message: "Merge wording without a merge" }, c("base")]
  const view = render(<HistoryGitgraphReact commits={items} currentBranch="master" selectedHash="ordinary" dark={dark} />)
  await waitFor(() => expect(view.container.querySelector('[data-history-dot][data-commit-hash="merge-tip"]')).toBeTruthy())
  const merge = view.container.querySelector('[data-history-dot][data-commit-hash="merge-tip"]')!
  const ordinary = view.container.querySelector('[data-history-dot][data-commit-hash="ordinary"]')!
  expect(merge.getAttribute("data-commit-kind")).toBe("merge")
  expect(merge.querySelector(".history-merge-core")).not.toBeNull()
  expect(ordinary.getAttribute("data-commit-kind")).toBe("commit")
  expect(ordinary.querySelector(".history-merge-core")).toBeNull()
  for (const node of [ordinary, merge]) {
    const dot = node.querySelector(".history-commit-dot")!
    expect(dot.getAttribute("stroke")).toMatch(/^#/)
    expect(dot.getAttribute("fill")).toContain("color-mix")
    expect(dot.getAttribute("fill")).toContain(dark ? "#20242a" : "#fff")
  }
  await waitFor(() => expect(ordinary.getAttribute("data-selected")).toBe("true"))
  expect(ordinary.querySelector(".history-selection-ring")).not.toBeNull()
  expect(merge.getAttribute("data-selected")).toBe("false")
})

it.each([HistoryGitgraphReact, HistoryMermaid])("keeps checkout markers distinct from selection in each diagram", async Renderer => {
  const items = [c("newer", ["head"], ["feature"]), c("head", ["base"], ["HEAD"]), c("base")]
  const view = render(<Renderer commits={items} currentBranch="" selectedHash="newer" dark={false} />)
  await waitFor(() => expect(view.container.querySelector('[data-commit-hash="head"] .history-head-ring')).toBeTruthy())
  expect(view.getAllByLabelText("当前检出提交（HEAD）")).toHaveLength(1)
  expect(view.container.querySelector('[data-commit-hash="newer"] .history-head-ring')).toBeNull()
  const svg = view.container.querySelector("svg")
  view.rerender(<Renderer commits={items} currentBranch="" selectedHash="base" dark={false} />)
  await waitFor(() => expect(view.container.querySelector('[data-commit-hash="base"][data-selected="true"]')).toBeTruthy())
  expect(view.container.querySelector('[data-commit-hash="head"][data-head="true"]')).toBeTruthy()
  expect(view.container.querySelector('[data-commit-hash="head"] .history-head-ring')).toBeTruthy()
  expect(view.container.querySelector("svg")).toBe(svg)
})

it.each([{ items: commits }, { items: [c("orphan-one"), c("orphan-two")] }])("renders the real Gitgraph React fork and all tips without reconstructing SVG on selection", async ({ items }) => {
  const view = render(
    <HistoryGitgraphReact
      commits={items}
      currentBranch="master"
      selectedHash={items[0].hash}
      dark={false}
    />
  )
  await waitFor(() => expect(view.container.querySelector(`[data-commit-hash="${items[0].hash}"][data-selected="true"]`)).toBeTruthy())
  expect([...view.container.querySelectorAll('[role="columnheader"]')].map(node => node.textContent)).toEqual(["分支 / 标签", "提交图", "提交信息", "作者", "提交时间"])
  for (const item of items) {
    const row = view.container.querySelector<HTMLElement>(`.history-table-row[data-commit-hash="${item.hash}"]`)!
    expect(row.querySelector(".history-table-message")?.textContent).toContain(item.message)
    expect(row.textContent).toContain(item.author)
    expect(row.textContent).toContain(item.date)
    await waitFor(() => {
      const dot = view.container.querySelector<SVGElement>(`[data-history-dot][data-commit-hash="${item.hash}"]`)!
      expect(row.style.top).toBe(`${Number(dot.dataset.rowY)}px`)
    })
  }
  if (items.some((item) => item.parents.length)) expect(view.container.querySelectorAll("svg path").length).toBeGreaterThan(0)
  if (items === commits) expect(view.container.textContent).toContain("v1")
  for (const commit of items) expect(view.container.querySelector(`[data-commit-hash="${commit.hash}"]`)).toBeTruthy()
  const svg = view.container.querySelector("svg")
  view.rerender(
    <HistoryGitgraphReact
      commits={items.map((commit) => ({ ...commit }))}
      currentBranch="master"
      selectedHash={items[1].hash}
      dark={false}
    />
  )
  await waitFor(() => expect(view.container.querySelector(`[data-commit-hash="${items[1].hash}"][data-selected="true"]`)).toBeTruthy())
  expect(view.container.querySelector("svg")).toBe(svg)
  const bullet = view.container.querySelector(`[data-history-dot][data-commit-hash="${items[0].hash}"]`)
  const older = c("older-boundary")
  view.rerender(<HistoryGitgraphReact commits={[...items, older]} currentBranch="master" selectedHash={items[1].hash} dark={false} />)
  await waitFor(() => expect(view.container.querySelector('[data-history-dot][data-commit-hash="older-boundary"]')).toBeTruthy())
  expect(view.container.querySelector("svg")).toBe(svg)
  expect(view.container.querySelector(`[data-history-dot][data-commit-hash="${items[0].hash}"]`)).toBe(bullet)
})

it.each([{ items: commits }, { items: [c("orphan-one"), c("orphan-two")] }])(
  "renders horizontal topology with real refs, selectable nodes and stable SVG on selection",
  async ({ items }) => {
    const style = document.createElement("style")
    style.textContent = diagramStyles
    document.head.appendChild(style)
    const view = render(
      <HistoryMermaid
        commits={items}
        currentBranch="master"
        selectedHash={items[0].hash}
        dark={false}
      />
    )
    await waitFor(() => expect(view.container.querySelector(".history-mermaid svg")).toBeTruthy(), { timeout: 15000 })
    expect(view.container.querySelector("g.node")).toBeNull()
    expect(view.container.querySelector("[data-commit-hash]")).toBeTruthy()
    expect(view.container.querySelectorAll('[role="button"][data-commit-hash]').length).toBe(items.length)
    expect(view.container.textContent).not.toMatch(/轨道|合并记录/)
    if (items === commits) {
      expect(view.container.textContent).toContain("master")
      expect(view.container.querySelectorAll("path").length).toBeGreaterThan(0)
      const first = view.container.querySelector(`[data-commit-hash="${items[0].hash}"]`)!
      const second = view.container.querySelector(`[data-commit-hash="${items[1].hash}"]`)!
      expect(getComputedStyle(first).stroke).not.toBe("#2563eb")
      const laneYs = [...view.container.querySelectorAll('[role="button"][data-commit-hash]')]
        .map(node => Number(node.getAttribute("transform")!.match(/, (\d+)\)/)![1]))
      const uniqueYs = [...new Set(laneYs)].sort((a, b) => a - b)
      expect(uniqueYs[1] - uniqueYs[0]).toBe(64)
      expect(first.getAttribute("transform")).toMatch(/translate\(40,/)
      expect(second.getAttribute("transform")).toMatch(/translate\(180,/)
    }
    const svg = view.container.querySelector("svg")
    expect(svg).toBeTruthy()
    expect(view.container.querySelector('[role="alert"]')).toBeNull()
    view.rerender(
      <HistoryMermaid
        commits={items.map((commit) => ({ ...commit }))}
        currentBranch="master"
        selectedHash={items[1].hash}
        dark={false}
      />
    )
    await waitFor(() => expect(view.container.querySelector(`[data-commit-hash="${items[1].hash}"][data-selected="true"]`)).toBeTruthy())
    expect(view.container.querySelector("svg")).toBe(svg)
    style.remove()
  },
  20000
)


it("shows branch identity along each line instead of commit subjects", () => {
  const items = [c("tip", ["main", "side"], ["HEAD -> dev", "origin/dev"]), c("side", ["base"]), c("main", ["base"]), c("base")]
  items[0].message = "Merge branch 'feature/login' into dev"
  const view = render(<HistoryMermaid commits={items} currentBranch="dev" selectedHash="tip" dark={false} />)
  const labels = [...view.container.querySelectorAll("[data-branch-label]")].map(node => node.getAttribute("data-branch-label"))
  expect(labels).toContain("dev · origin/dev")
  expect(labels).toContain("feature/login")
  const visibleText = [...view.container.querySelectorAll("text")].map(node => node.textContent).join(" ")
  expect(visibleText).not.toContain("Merge branch")
  expect(visibleText).not.toContain("提交 main")
  expect(visibleText).toContain("tip")
  expect(view.container.querySelector('[data-commit-hash="tip"] title')?.textContent).toContain(items[0].message)
})
