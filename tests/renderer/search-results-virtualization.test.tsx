import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { SearchPanel } from "@/pages/search/components/search-panel"
import { registerEditorSearchHighlights } from "@/pages/search/editor-search-highlights"
import type { editor } from "monaco-editor"
import { Profiler } from "react"
import { SEARCH_OPEN_FILES_REQUEST, type SearchOpenFilesRequest } from "@/pages/search/use-open-search-files"

vi.mock("@/features/file-icons", () => ({ FileThemeIcon: () => null }))
vi.mock("@/pages/search/replace-search-results", () => ({ replaceSearchResults: vi.fn().mockResolvedValue(undefined) }))
vi.mock("@/pages/search/use-live-search-results", () => ({ useLiveSearchResults: (result: unknown) => result }))
vi.mock("@/components/workspace/components/layout-aside/layout-workspace-sidebar/utils", () => ({ getFilePresentation: () => ({ color: "" }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("passes all open tab paths to the background search and reruns when tabs change", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const searchContent = vi.fn(async () => ({ matches: [], truncated: false }))
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent })
  let files = ["/project/a.ts", "/project/b.ts", "/project/c.ts", "/project/evicted.ts"]
  const provide = (event: Event) => {
    const request = (event as CustomEvent<SearchOpenFilesRequest>).detail
    if (request.root === "/project") request.provide(files)
  }
  window.addEventListener(SEARCH_OPEN_FILES_REQUEST, provide)
  try {
    render(<SearchPanel root="/project" onSelect={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "a" } })
    await waitFor(() => expect(searchContent).toHaveBeenCalledOnce())
    expect(searchContent.mock.calls[0][0]).toMatchObject({ openFiles: files })
    files = files.slice(0, 2)
    act(() => window.dispatchEvent(new Event("vessel:file-menu-refresh")))
    await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(2))
    expect(searchContent.mock.calls[1][0]).toMatchObject({ openFiles: files })
  } finally { window.removeEventListener(SEARCH_OPEN_FILES_REQUEST, provide) }
})

it("uses the shared Checkbox and reruns search when ignored files are included", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const searchContent = vi.fn(async () => ({ matches: [], truncated: false }))
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent })
  render(<SearchPanel root="/project" onSelect={vi.fn()} />)
  const checkbox = screen.getByRole("checkbox", { name: "包含被忽略文件" })
  expect(checkbox.tagName).toBe("BUTTON")
  expect(checkbox.getAttribute("aria-checked")).toBe("false")
  expect(screen.getByText("已启用排除设置和忽略文件")).toBeTruthy()
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(1))
  fireEvent.click(checkbox)
  expect(checkbox.getAttribute("aria-checked")).toBe("true")
  expect(screen.getByText("已禁用排除设置和忽略文件")).toBeTruthy()
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(2))
  expect(searchContent.mock.calls[1][0]).toMatchObject({ includeIgnored: true })
})

it("coalesces rapid progress batches, retains the final batch and exposes an adjustable subset limit", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  let progress: (value: any) => void = () => undefined
  let finish!: (value: any) => void
  const searchContent = vi.fn((_options: any) => new Promise<any>(resolve => { finish = resolve }))
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent, onContentSearchProgress: (listener: typeof progress) => { progress = listener; return () => {} } })
  let commits = 0
  const { container } = render(<Profiler id="search" onRender={() => commits++}><SearchPanel root="/project" onSelect={vi.fn()} /></Profiler>)
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "a" } })
  await waitFor(() => expect(searchContent).toHaveBeenCalledOnce())
  expect(searchContent.mock.calls[0][0].maxResults).toBe(20000)
  const requestId = searchContent.mock.calls[0][0].requestId
  const before = commits
  vi.useFakeTimers()
  try {
    for (let batch = 0; batch < 20; batch++) act(() => progress({ requestId, matches: Array.from({ length: 1000 }, (_, index) => ({ path: "/project/a.ts", relativePath: "a.ts", line: batch * 1000 + index + 1, column: 1, text: "a", ranges: [{ start: 0, end: 1 }] })) }))
    expect(commits - before).toBe(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(commits - before).toBeLessThanOrEqual(2)
    expect(screen.getByText("20000 处匹配 · 1 个文件 · 搜索中…")).toBeTruthy()
    expect(container.querySelectorAll(".search-match").length).toBeLessThan(100)
    await act(async () => finish({ matches: [], truncated: true }))
    expect(screen.getByText(/磁盘搜索及每个已打开文件各限 20000/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText("更多搜索选项"))
    expect((screen.getByLabelText("搜索结果上限") as HTMLInputElement).value).toBe("20000")
  } finally { vi.useRealTimers() }
})

it("clears results and pending progress without changing filters, then refreshes the current search", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  let progress: (value: any) => void = () => undefined
  const off = vi.fn()
  const finish: ((value: any) => void)[] = []
  const searchContent = vi.fn((_options: any) => new Promise<any>(resolve => finish.push(resolve)))
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent, onContentSearchProgress: (listener: typeof progress) => { progress = listener; return off } })
  render(<SearchPanel root="/project" onSelect={vi.fn()} />)
  fireEvent.click(screen.getByLabelText("更多搜索选项"))
  fireEvent.change(screen.getByLabelText("包含文件"), { target: { value: "*.ts" } })
  fireEvent.change(screen.getByLabelText("替换内容"), { target: { value: "new" } })
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(1))
  const requestId = searchContent.mock.calls[0][0].requestId
  const match = { path: "/project/file.ts", relativePath: "file.ts", line: 1, column: 1, text: "needle", ranges: [{ start: 0, end: 6 }] }
  act(() => progress({ requestId, matches: [match] }))
  await waitFor(() => expect(screen.getByText("1 处匹配 · 1 个文件 · 搜索中…")).toBeTruthy())
  const stale = progress
  fireEvent.click(screen.getByLabelText("清除搜索结果"))
  act(() => stale({ requestId, matches: [match] }))
  expect(screen.getByText("0 处匹配 · 0 个文件")).toBeTruthy()
  expect(screen.getByText("搜索结果已清除")).toBeTruthy()
  expect((screen.getByLabelText("搜索文件内容") as HTMLInputElement).value).toBe("needle")
  expect((screen.getByLabelText("包含文件") as HTMLInputElement).value).toBe("*.ts")
  expect((screen.getByLabelText("替换内容") as HTMLInputElement).value).toBe("new")
  expect(off).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByLabelText("刷新搜索"))
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(2))
  expect(searchContent.mock.calls[1][0]).toMatchObject({ root: "/project", query: "needle", include: "*.ts" })
  const secondId = searchContent.mock.calls[1][0].requestId
  await act(async () => finish[0]({ matches: [], truncated: false }))
  act(() => progress({ requestId: secondId, matches: [match] }))
  await waitFor(() => expect(screen.getByText("1 处匹配 · 1 个文件 · 搜索中…")).toBeTruthy())
  await act(async () => finish[1]({ matches: [], truncated: false }))
  fireEvent.click(screen.getByLabelText("从搜索结果中移除 file.ts"))
  fireEvent.click(screen.getByLabelText("刷新搜索"))
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(3))
  act(() => progress({ requestId: searchContent.mock.calls[2][0].requestId, matches: [match] }))
  await waitFor(() => expect(screen.getByLabelText("从搜索结果中移除 file.ts")).toBeTruthy())
})

it("toggles advanced filters without resetting them and replaces only the remaining displayed results", async () => {
  const { replaceSearchResults } = await import("@/pages/search/replace-search-results")
  vi.mocked(replaceSearchResults).mockClear()
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const match = (name: string) => ({ path: `/project/${name}`, relativePath: name, line: 1, column: 1, text: "needle", ranges: [{ start: 0, end: 6 }] })
  const matches = [match("one.md"), match("two.vue")]
  const searchContent = vi.fn(async () => ({ matches, truncated: false }))
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent })
  render(<SearchPanel root="/project" onSelect={vi.fn()} />)
  expect(screen.getByLabelText("替换内容")).toBeTruthy()
  expect(screen.queryByLabelText("搜索范围")).toBeNull()
  expect(screen.getByLabelText("全部替换").hasAttribute("disabled")).toBe(true)
  const more = screen.getByLabelText("更多搜索选项")
  fireEvent.click(more)
  expect(more.getAttribute("aria-expanded")).toBe("true")
  fireEvent.change(screen.getByLabelText("包含文件"), { target: { value: "*.md,*.vue" } })
  fireEvent.click(more)
  expect(screen.queryByLabelText("包含文件")).toBeNull()
  fireEvent.click(more)
  expect((screen.getByLabelText("包含文件") as HTMLInputElement).value).toBe("*.md,*.vue")
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
  await screen.findByText("2 处匹配 · 2 个文件")
  fireEvent.click(screen.getByLabelText("从搜索结果中移除 one.md"))
  fireEvent.change(screen.getByLabelText("替换内容"), { target: { value: "new" } })
  fireEvent.click(screen.getByLabelText("全部替换"))
  await screen.findByText("已替换 1 处匹配 · 1 个文件")
  expect(replaceSearchResults).toHaveBeenCalledWith("/project", [["/project/two.vue", [matches[1]]]], "new", "needle", false, false)
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(2))
  expect(screen.queryByLabelText("从搜索结果中移除 one.md")).toBeNull()
})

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
  await waitFor(() => expect(screen.getByText("1 处匹配 · 1 个文件 · 搜索中…")).toBeTruthy())
  fireEvent.click(screen.getByLabelText("从搜索结果中移除 one.ts"))
  act(() => progress({ requestId, matches: [match("one.ts"), match("two.ts")] }))
  expect(screen.queryByLabelText("从搜索结果中移除 one.ts")).toBeNull()
  await waitFor(() => expect(screen.getByLabelText("从搜索结果中移除 two.ts")).toBeTruthy())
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
  await waitFor(() => expect(screen.getByLabelText("从搜索结果中移除 two.ts")).toBeTruthy())
  expect(onSelect).not.toHaveBeenCalled()
  expect(searchContent).toHaveBeenCalledTimes(1)
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "need" } })
  await screen.findByText("3 处匹配 · 2 个文件")
  expect(screen.getByLabelText("从搜索结果中移除 one.ts")).toBeTruthy()
  fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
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

it("publishes search highlights to editors and clears them when results are dismissed or the panel closes", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const match = { path: "/project/file.vue", relativePath: "file.vue", line: 1, column: 1, text: "needle", ranges: [{ start: 0, end: 6 }] }
  vi.stubGlobal("electronAPI", { cancelContentSearch: vi.fn(), searchContent: vi.fn(async () => ({ matches: [match], truncated: false })) })
  const set = vi.fn(), clear = vi.fn()
  const subscription = registerEditorSearchHighlights({
    createDecorationsCollection: () => ({ set, clear }),
    getModel: () => ({ isDisposed: () => false, getFullModelRange: () => ({}), findMatches: () => [{ range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 7 } }] }),
    onDidChangeModelContent: () => ({ dispose: vi.fn() }), onDidChangeModel: () => ({ dispose: vi.fn() })
  } as unknown as editor.IStandaloneCodeEditor, match.path)
  try {
    const view = render(<SearchPanel root="/project" onSelect={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "needle" } })
    await screen.findByText("1 处匹配 · 1 个文件")
    expect(set).toHaveBeenCalledWith([expect.objectContaining({ options: expect.objectContaining({ className: "findMatch" }) })])
    clear.mockClear()
    fireEvent.click(screen.getByLabelText("从搜索结果中移除 file.vue"))
    expect(clear).toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText("搜索文件内容"), { target: { value: "need" } })
    await screen.findByText("1 处匹配 · 1 个文件")
    clear.mockClear()
    view.unmount()
    expect(clear).toHaveBeenCalled()
  } finally { subscription.dispose() }
})
