import { createRef } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FileSearch } from "@/components/workspace/components/layout-main/file-search"
import { TooltipProvider } from "@/components/ui/tooltip"
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it("delegates the search button to the active Git Graph instead of the document popover", () => {
  const contentHost = createRef<HTMLDivElement>()
  const find = vi.fn()
  render(<TooltipProvider><FileSearch path="vessel-git-graph:/project" contentHost={contentHost} />
    <div ref={contentHost}><div className="vessel-git-graph" data-testid="graph" /></div></TooltipProvider>)
  screen.getByTestId("graph").addEventListener("vessel:find-in-git-graph", find)
  fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
  expect(find).toHaveBeenCalledOnce()
  expect(screen.queryByRole("textbox", { name: "文件内容关键词" })).toBeNull()
})

it("routes the search button and Command-F outside Monaco to the active editor's native find", () => {
  const contentHost = createRef<HTMLDivElement>()
  const activeFind = vi.fn(), hiddenFind = vi.fn()
  const read = vi.fn()
  window.electronAPI = { ...window.electronAPI, readContent: read }
  render(<TooltipProvider>
    <FileSearch path="/active.vue" contentHost={contentHost} />
    <div ref={contentHost}>
      <div data-document-tab="/hidden.vue" aria-hidden="true"><div className="vessel-code-editor" data-testid="hidden-code" /></div>
      <div data-document-tab="/active.vue" aria-hidden="false"><div className="vessel-code-editor" data-testid="active-code"><div className="monaco-editor"><textarea aria-label="代码编辑器" /></div></div></div>
    </div>
  </TooltipProvider>)
  screen.getByTestId("active-code").addEventListener("vessel:find-in-editor", activeFind)
  screen.getByTestId("hidden-code").addEventListener("vessel:find-in-editor", hiddenFind)
  vi.spyOn(contentHost.current!, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList)
  fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
  expect(activeFind).toHaveBeenCalledOnce()
  expect(screen.queryByRole("textbox", { name: "文件内容关键词" })).toBeNull()
  fireEvent.keyDown(window, { key: "f", metaKey: true })
  expect(activeFind).toHaveBeenCalledTimes(2)
  // Native Monaco handles the shortcut itself rather than receiving it twice.
  expect(fireEvent.keyDown(screen.getByRole("textbox", { name: "代码编辑器" }), { key: "f", ctrlKey: true })).toBe(true)
  expect(activeFind).toHaveBeenCalledTimes(2)
  expect(hiddenFind).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
})

it("leaves Command-F in a secondary Monaco pane to that editor", () => {
  const contentHost = createRef<HTMLDivElement>()
  render(<TooltipProvider>
    <FileSearch path="/primary.md" contentHost={contentHost} />
    <div ref={contentHost}><p>Primary document</p></div>
    <div className="vessel-code-editor"><div className="monaco-editor"><textarea aria-label="拆分编辑器" /></div></div>
  </TooltipProvider>)
  vi.spyOn(contentHost.current!, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList)
  expect(fireEvent.keyDown(screen.getByRole("textbox", { name: "拆分编辑器" }), { key: "f", metaKey: true })).toBe(true)
  expect(screen.queryByRole("textbox", { name: "文件内容关键词" })).toBeNull()
})
it("scrolls to the chosen match rather than the first repeated keyword", async () => {
  const contentHost = createRef<HTMLDivElement>()
  const scroll = vi.fn()
  HTMLElement.prototype.scrollIntoView = scroll
  render(
    <TooltipProvider>
      <FileSearch
        path="/note.md"
        contentHost={contentHost}
      />
      <div ref={contentHost}>
        <div className="vditor-ir">
          <div className="vditor-reset">
            <p>两网第一处</p>
            <p>两网第二处</p>
          </div>
        </div>
      </div>
    </TooltipProvider>
  )
  fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
  fireEvent.change(await screen.findByRole("textbox", { name: "文件内容关键词" }), { target: { value: "两网" } })
  const result = await screen.findByRole("button", { name: /两网第二处/ })
  fireEvent.click(result)
  await waitFor(() => expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: "center" })))
  expect(scroll.mock.instances[0]).toBe(contentHost.current?.querySelectorAll("p")[1])
})

it("keeps search open through outside clicks, editor focus, Escape and result selection until explicitly closed", async () => {
  const contentHost = createRef<HTMLDivElement>()
  render(<TooltipProvider>
    <FileSearch path="/note.md" contentHost={contentHost} />
    <div ref={contentHost}><div className="vditor-ir"><div className="vditor-reset"><p>查找目标</p></div></div><textarea aria-label="编辑区" /></div>
    <button>其他操作</button>
  </TooltipProvider>)
  fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
  const input = await screen.findByRole("textbox", { name: "文件内容关键词" })
  fireEvent.change(input, { target: { value: "目标" } })
  expect(await screen.findByRole("button", { name: /查找目标/ })).toBeTruthy()
  // Radix installs its outside pointer listener on the next task.
  await new Promise(resolve => setTimeout(resolve, 0))
  const outside = screen.getByRole("button", { name: "其他操作" })
  fireEvent.pointerDown(outside)
  fireEvent.click(outside)
  fireEvent.focusIn(screen.getByRole("textbox", { name: "编辑区" }))
  fireEvent.keyDown(input, { key: "Escape" })
  fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
  fireEvent.click(screen.getByRole("button", { name: /查找目标/ }))
  expect(screen.getByRole("textbox", { name: "文件内容关键词" })).toHaveProperty("value", "目标")
  fireEvent.click(screen.getByRole("button", { name: "关闭搜索" }))
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "文件内容关键词" })).toBeNull())
})

it("closes on route navigation, including when the active file path stays the same", async () => {
  const contentHost = createRef<HTMLDivElement>()
  const view = (routeKey: string, path = "/note.md") => <TooltipProvider><FileSearch path={path} routeKey={routeKey} contentHost={contentHost} /><div ref={contentHost}><div className="vditor-ir"><div className="vditor-reset"><p>查找目标</p></div></div></div></TooltipProvider>
  const rendered = render(view("initial"))
  fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
  expect(await screen.findByRole("textbox", { name: "文件内容关键词" })).toBeTruthy()
  rendered.rerender(view("next-route"))
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "文件内容关键词" })).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
  expect(await screen.findByRole("textbox", { name: "文件内容关键词" })).toBeTruthy()
  rendered.rerender(view("next-route", "/other.md"))
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "文件内容关键词" })).toBeNull())
})
