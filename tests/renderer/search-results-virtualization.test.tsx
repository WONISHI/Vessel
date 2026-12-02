import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { SearchPanel } from "@/pages/search/components/search-panel"

vi.mock("@/features/file-icons", () => ({ FileThemeIcon: () => null }))
vi.mock("@/pages/search/use-live-search-results", () => ({ useLiveSearchResults: (result: unknown) => result }))
vi.mock("@/components/workspace/components/layout-aside/layout-workspace-sidebar/utils", () => ({ getFilePresentation: () => ({ color: "" }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("shows progress before completion, retains dismissals across batches and rejects stale search progress", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  let progress: (value: any) => void = () => undefined
  let finish: (value: any) => void = () => undefined
  const off = vi.fn()
  const searchContent = vi.fn((_options: any) => new Promise<any>(resolve => { finish = resolve }))
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent, onContentSearchProgress: (listener: typeof progress) => { progress = listener; return off } })
  render(<SearchPanel root="/project" onSelect={vi.fn()} />)
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(1))
  const requestId = searchContent.mock.calls[0][0].requestId
  const match = (file: string) => ({ path: `/project/${file}`, relativePath: file, line: 1, column: 1, text: "needle", ranges: [{ start: 0, end: 6 }] })
  act(() => progress({ requestId, matches: [match("one.ts")] }))
  expect(screen.getByText("1 处匹配 · 1 个文件 · 搜索中…")).toBeTruthy()
  fireEvent.click(screen.getByLabelText("从搜索结果中移除 one.ts"))
  act(() => progress({ requestId, matches: [match("one.ts"), match("two.ts")] }))
  expect(screen.queryByLabelText("从搜索结果中移除 one.ts")).toBeNull()
  expect(screen.getByLabelText("从搜索结果中移除 two.ts")).toBeTruthy()
  await act(async () => finish({ matches: [], truncated: false }))
  expect(screen.getByText("1 处匹配 · 1 个文件")).toBeTruthy()
  const stale = progress
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "other" } })
  act(() => stale({ requestId, matches: [match("stale.ts")] }))
  expect(screen.queryByLabelText("从搜索结果中移除 stale.ts")).toBeNull()
  expect(off).toHaveBeenCalled()
})

it("dismisses only the chosen file's results and restores them on a new search", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const match = (file: string, line: number) => ({ path: `/project/${file}`, relativePath: file, line, column: 1, text: "needle", ranges: [{ start: 0, end: 6 }] })
  const searchContent = vi.fn(async () => ({ matches: [match("one.ts", 1), match("one.ts", 2), match("two.ts", 1)], truncated: false }))
  const onSelect = vi.fn()
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent })
  render(<SearchPanel root="/project" onSelect={onSelect} />)
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
  await screen.findByText("3 处匹配 · 2 个文件")
  fireEvent.click(screen.getByLabelText("从搜索结果中移除 one.ts"))
  expect(screen.queryByLabelText("从搜索结果中移除 one.ts")).toBeNull()
  expect(screen.getByText("1 处匹配 · 1 个文件")).toBeTruthy()
  expect(screen.getByLabelText("从搜索结果中移除 two.ts")).toBeTruthy()
  expect(onSelect).not.toHaveBeenCalled()
  expect(searchContent).toHaveBeenCalledTimes(1)
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "need" } })
  await screen.findByText("3 处匹配 · 2 个文件")
  expect(screen.getByLabelText("从搜索结果中移除 one.ts")).toBeTruthy()
})

it("counts all results while mounting visible rows, reveals distant matches and preserves collapse", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const matches = Array.from({ length: 10000 }, (_, index) => ({ path: "/project/file.ts", relativePath: "file.ts", line: index + 1, column: 1, text: `needle ${index + 1}`, ranges: [{ start: 0, end: 6 }] }))
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent: vi.fn(async () => ({ matches, truncated: false })) })
  const onSelect = vi.fn()
  const { container } = render(<SearchPanel root="/project" onSelect={onSelect} />)
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
  await screen.findByText("10000 处匹配 · 1 个文件")
  expect(container.querySelectorAll(".search-match").length).toBeLessThan(100)
  const viewport = container.querySelector<HTMLDivElement>("[data-radix-scroll-area-viewport]")!
  viewport.scrollTop = 150000
  fireEvent.scroll(viewport)
  await waitFor(() => expect(container.querySelector('.search-match[data-title="needle 5000"]')!).toBeTruthy())
  fireEvent.click(container.querySelector('.search-match[data-title="needle 5000"]')!)
  expect(onSelect).toHaveBeenCalledWith(matches[4999])
  viewport.scrollTop = 0
  fireEvent.scroll(viewport)
  fireEvent.click(container.querySelector(".search-file-heading")!)
  expect(container.querySelectorAll(".search-match")).toHaveLength(0)
  fireEvent.click(container.querySelector(".search-file-heading")!)
  expect(container.querySelector('.search-match[data-title="needle 1"]')).toBeTruthy()
})
