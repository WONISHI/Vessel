import { setActivityBarCollapsed } from "@/features/activity-bar/collapse"
import { StatusBar } from "@/components/ui/status-bar"
import { setStatusBarVisible, useStatusBarVisible } from "@/features/status-bar/visibility"
import { useToolboxImageImport } from "@/components/image-toolbox/import-state"
import { act, within, cleanup, renderHook, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { mockCalendarBrowser } from "./calendar-browser-mocks"
beforeEach(mockCalendarBrowser)
import { TransitStatus } from "@/components/transit/panel/components/transit-status"
import { TransitPanel } from "@/components/transit/panel/components/transit-panel"
import { readFileSync } from "node:fs"
const transitCss = readFileSync("src/renderer/src/components/transit/panel/components/transit.css", "utf8")
const separatorCss = readFileSync("src/renderer/src/components/ui/resize-handle.css", "utf8")
const state = vi.hoisted(() => ({ push: vi.fn(), select: vi.fn(), selected: "one", items: [{ id: "one", kind: "text", title: "片段一", content: "示例文本" }, { id: "two", kind: "text", title: "片段二", content: "第二段" }] }))
vi.mock("@vessel/react-router", () => ({ useRouter: () => ({ push: state.push }) }))
vi.mock("@/components/transit/state", () => ({ useTransit: () => ({ items: state.items, selected: state.selected }), selectTransit: state.select }))
vi.mock("@/components/transit/text-preview", () => ({ TransitTextPreview: ({ content }: { content: string }) => <pre>{content}</pre> }))
vi.mock("@/components/transit/file-preview", () => ({ FilePreview: ({ imageDetailsHidden, onImageDetailsHiddenChange }: { imageDetailsHidden: boolean; onImageDetailsHiddenChange: (hidden: boolean) => void }) => <><iframe title="文件编辑器" src="about:blank" /><button onClick={() => onImageDetailsHiddenChange(!imageDetailsHidden)}>{imageDetailsHidden ? "显示图片详情" : "隐藏图片详情"}</button></> }))
vi.mock("@/components/transit/panel/components/web-preview", () => ({ WebPreview: () => null }))
afterEach(() => { cleanup(); localStorage.removeItem("vessel-transit-status-visible"); setStatusBarVisible(true); vi.unstubAllGlobals(); vi.restoreAllMocks(); state.select.mockClear(); state.push.mockClear() })
it("copies clipboard text and opens the shared calendar without a bottom dock button", async () => {
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
  render(<TransitStatus item={{ id: "one", kind: "text", title: "片段", content: "示例文本" }} onRefresh={vi.fn()} />)
  expect(screen.getByText("4 字")).toBeTruthy()
  expect(document.querySelector("time")?.textContent).toMatch(/年\d{2}月\d{2}日/)
  expect(screen.getByText(/星期[日一二三四五六]/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "复制中转文本" }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("示例文本"))
  expect(screen.queryByRole("button", { name: "中转站停靠方式" })).toBeNull()
  expect(screen.getByRole("button", { name: "复制中转文本" }).textContent).toBe("复制")
  fireEvent.click(screen.getByRole("button", { name: "查看日历" }))
  expect(await screen.findByLabelText("只读日历")).toBeTruthy()
  expect(document.querySelector('[data-radix-popper-content-wrapper] > [role="dialog"]')?.className).toContain("z-[300]")
})
it("shows file metadata without fetching a second copy", () => {
  render(<TransitStatus item={{ id: "one", kind: "file", root: "/vault", title: "index.ts", content: "/vault/index.ts" }} file={{ kind: "text", content: "one\ntwo" }} onRefresh={vi.fn()} />)
  expect(screen.getByText("index.ts")).toBeTruthy()
  expect(screen.getByText("2 行")).toBeTruthy()
})
it("switches fragments from the icon strip and closes the sheet", () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  render(<TransitPanel />)
  expect(screen.getAllByRole("tab")).toHaveLength(2)
  fireEvent.click(screen.getByRole("tab", { name: "片段二" }))
  expect(state.select).toHaveBeenCalledWith("two")
  fireEvent.click(screen.getByRole("button", { name: "关闭中转站" }))
  expect(state.select).toHaveBeenCalledWith(null)
})

it("reserves the remaining panel row for content when navigation and status bars are hidden", () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  localStorage.setItem("vessel-transit-tabs-visible", "true")
  try {
    render(<TransitPanel />)
    const surface = document.querySelector<HTMLElement>('[data-transit-surface]')!
    expect(surface.style.display).toBe("grid")
    expect(surface.style.gridTemplateRows).toBe("32px 32px minmax(0, 1fr) 32px")
    fireEvent.click(screen.getByRole("button", { name: "隐藏中转站标签栏" }))
    fireEvent.click(screen.getByRole("button", { name: "隐藏底部状态栏" }))
    expect(surface.style.gridTemplateRows).toBe("32px 0px minmax(0, 1fr) 0px")
    expect(screen.getByText("示例文本")).toBeTruthy()
  } finally { localStorage.removeItem("vessel-transit-tabs-visible") }
})

it("shows four tabs per page and the remaining two when advancing past item four", () => {
  const original = state.items
  state.items = Array.from({ length: 6 }, (_, index) => ({ id: `item-${index}`, kind: "text", title: `片段${index + 1}`, content: `内容${index + 1}` }))
  state.selected = "item-3"
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  try {
    const view = render(<TransitPanel />)
    expect(screen.getAllByRole("tab")).toHaveLength(4)
    expect(screen.queryByRole("tab", { name: "片段5" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "下一个中转项" }))
    expect(state.select).toHaveBeenCalledWith("item-4")
    state.selected = "item-4"
    view.rerender(<TransitPanel />)
    expect(screen.getAllByRole("tab")).toHaveLength(2)
    expect(screen.getByRole("tab", { name: "片段5" })).toBeTruthy()
    expect(screen.getByRole("tab", { name: "片段6" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "上一个中转项" }))
    expect(state.select).toHaveBeenCalledWith("item-3")
  } finally { state.items = original; state.selected = "one" }
})
it("uses Markdown document statistics and exposes webpage search and refresh", () => {
  const view = render(<TransitStatus item={{ id: "md", kind: "file", title: "note.md", root: "/vault", content: "/vault/note.md" }} file={{ kind: "markdown", content: "Hello world\nnext" }} onRefresh={vi.fn()} />)
  expect(screen.getByText("3 词")).toBeTruthy()
  expect(screen.getByText("16 字")).toBeTruthy()
  view.unmount()
  const search = vi.fn(), refresh = vi.fn()
  render(<TransitStatus item={{ id: "url", kind: "url", title: "网页", content: "https://example.com" }} onSearch={search} onRefresh={refresh} />)
  fireEvent.click(screen.getByRole("button", { name: "搜索中转网页" }))
  fireEvent.click(screen.getByRole("button", { name: "刷新中转网页" }))
  expect(search).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledOnce()
})
it("shows decoded image dimensions and byte size with an edit action", async () => {
  vi.stubGlobal("Image", class {
    naturalWidth = 640; naturalHeight = 480; onload: (() => void) | null = null
    set src(_value: string) { this.onload?.() }
  })
  render(<TransitStatus item={{ id: "image", kind: "file", root: "/vault", title: "image.png", content: "/vault/image.png" }} file={{ kind: "image", content: "data:image/png;base64,YWJj" }} onRefresh={vi.fn()} />)
  expect(await screen.findByText("640 × 480")).toBeTruthy()
  expect(screen.getByText("3 B")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "编辑中转图片" }))
  const imported = renderHook(() => useToolboxImageImport())
  expect(imported.result.current?.source).toBe("data:image/png;base64,YWJj")
  expect(state.push).toHaveBeenCalledWith("/image")
  expect(state.select).toHaveBeenCalledWith(null)
})

it('aligns the preview with the window top and supports its toolbar actions', async () => {
  vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const openTransitWindow = vi.fn(async () => {})
  vi.stubGlobal('electronAPI', { openTransitWindow })
  render(<TransitPanel />)
  const sheet = screen.getByRole('dialog')
  expect(sheet.style.top).toBe('0px')
  expect(sheet.style.height).toBe('100dvh')
  fireEvent.click(screen.getByRole('button', { name: '展开' }))
  expect(screen.getByRole('button', { name: '还原' })).toBeTruthy()
  expect(screen.queryByLabelText('隐藏活动栏')).toBeNull()
  expect(screen.queryByLabelText('显示活动栏')).toBeNull()
  fireEvent.click(screen.getByLabelText('隐藏底部状态栏'))
  expect(screen.queryByLabelText('底部状态栏')).toBeNull()
  fireEvent.click(screen.getByLabelText('显示底部状态栏'))
  expect(sheet.style.left).toBe('52px')
  expect(screen.getByLabelText('底部状态栏')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '还原' }))
  fireEvent.click(screen.getByRole('button', { name: '独立窗口' }))
  await waitFor(() => expect(openTransitWindow).toHaveBeenCalledOnce())
  fireEvent.click(screen.getByRole('button', { name: '中转站停靠方式' }))
  fireEvent.click(await screen.findByRole('button', { name: '悬浮' }))
  expect(document.querySelector('.transit-sheet.rounded-xl')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '关闭中转站' }))
  expect(state.select).toHaveBeenCalledWith(null)
})


it("keeps image details hidden across every dock and fullscreen transition", async () => {
  const original = state.items
  state.items = [{ id: "one", kind: "file", title: "photo.png", content: "/photo.png", root: "/vault" }] as unknown as typeof state.items
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  try {
    render(<TransitPanel />)
    const dock = screen.getByRole("button", { name: "中转站停靠方式" })
    expect(screen.queryByRole("navigation", { name: "中转项轮播" })).toBeNull()
    expect(dock.parentElement?.className).toContain("ml-auto")
    fireEvent.click(await screen.findByRole("button", { name: "隐藏图片详情" }))
    for (const label of ["左侧", "顶部", "底部", "悬浮", "右侧"]) {
      fireEvent.click(screen.getByRole("button", { name: "中转站停靠方式" }))
      fireEvent.click(await screen.findByRole("button", { name: label }))
      expect(await screen.findByRole("button", { name: "显示图片详情" })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole("button", { name: "展开" }))
    expect(await screen.findByRole("button", { name: "显示图片详情" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "还原" }))
    expect(await screen.findByRole("button", { name: "显示图片详情" })).toBeTruthy()
  } finally { state.items = original }
})


it("toggles only the transit footer independently of the application status bar", () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  setStatusBarVisible(true)
  const view = render(<><StatusBar left="应用状态栏" /><TransitPanel /></>)
  const sheet = within(screen.getByRole("dialog"))
  expect(sheet.getByLabelText("底部状态栏")).toBeTruthy()
  fireEvent.click(sheet.getByLabelText("隐藏底部状态栏"))
  expect(sheet.queryByLabelText("底部状态栏")).toBeNull()
  expect(screen.getByText("应用状态栏")).toBeTruthy()
  expect(renderHook(() => useStatusBarVisible()).result.current).toBe(true)
  view.unmount()
  render(<><StatusBar left="应用状态栏" /><TransitPanel /></>)
  expect(within(screen.getByRole("dialog")).queryByLabelText("底部状态栏")).toBeNull()
  act(() => setStatusBarVisible(false))
  fireEvent.click(screen.getByLabelText("显示底部状态栏"))
  expect(within(screen.getByRole("dialog")).getByLabelText("底部状态栏")).toBeTruthy()
  expect(screen.queryByText("应用状态栏")).toBeNull()
  expect(renderHook(() => useStatusBarVisible()).result.current).toBe(false)
})


it("preserves the same editor iframe across docking, floating, fullscreen and resizing", async () => {
  const original = state.items
  state.items = [{ id: "one", kind: "file", title: "sheet.xlsx", content: "/sheet.xlsx", root: "/vault" }] as unknown as typeof state.items
  try {
    render(<TransitPanel />)
    const editor = await screen.findByTitle("文件编辑器")
    const surface = editor.closest("[data-transit-surface]")!
    const observer = new MutationObserver(() => {})
    observer.observe(surface, { childList: true, subtree: true })
    for (const label of ["左侧", "顶部", "底部", "悬浮", "右侧"]) {
      fireEvent.click(screen.getByRole("button", { name: "中转站停靠方式" }))
      fireEvent.click(await screen.findByRole("button", { name: label }))
      expect(screen.getByTitle("文件编辑器")).toBe(editor)
      expect(editor.closest("[data-transit-surface]")).toBe(surface)
      expect(observer.takeRecords().some(record => [...record.removedNodes].some(node => node === editor || node.contains(editor)))).toBe(false)
      const handle = screen.getByRole("separator")
      const previous = handle.getAttribute("aria-valuenow")
      fireEvent.keyDown(handle, { key: label === "顶部" ? "ArrowDown" : label === "底部" ? "ArrowUp" : "ArrowRight" })
      expect(handle.getAttribute("aria-valuenow")).not.toBe(previous)
      fireEvent.click(screen.getByRole("button", { name: "展开" }))
      expect(surface.getAttribute("data-transit-surface")).toBe("full")
      expect(screen.getByTitle("文件编辑器")).toBe(editor)
      fireEvent.click(screen.getByRole("button", { name: "还原" }))
      expect(screen.getByTitle("文件编辑器")).toBe(editor)
    }
    observer.disconnect()
  } finally { state.items = original }
})

it("resizes from every opposite edge with pointer capture and restores embedded views after cancel or blur", async () => {
  vi.stubGlobal("PointerEvent", MouseEvent)
  const original = state.items
  state.items = [{ id: "one", kind: "file", title: "sheet.xlsx", content: "/sheet.xlsx", root: "/vault" }] as unknown as typeof state.items
  try {
    const view = render(<TransitPanel />)
    const editor = await screen.findByTitle("文件编辑器")
    for (const [label, side, dx, dy] of [["右侧", "right", -60, 0], ["左侧", "left", 60, 0], ["顶部", "top", 0, 60], ["底部", "bottom", 0, -60], ["悬浮", "floating", 60, 0]] as const) {
      fireEvent.click(screen.getByRole("button", { name: "中转站停靠方式" }))
      fireEvent.click(await screen.findByRole("button", { name: label }))
      const handle = screen.getByRole("separator")
      expect(handle.getAttribute("data-side")).toBe(side)
      expect(handle.classList.contains("vessel-panel-separator")).toBe(false)
      expect(handle.classList.contains("vessel-resize-handle")).toBe(true)
      let captured = false
      handle.setPointerCapture = vi.fn(() => { captured = true })
      handle.hasPointerCapture = vi.fn(() => captured)
      handle.releasePointerCapture = vi.fn(() => { captured = false })
      const before = Number(handle.getAttribute("aria-valuenow"))
      fireEvent.pointerDown(handle, { button: 0, clientX: 500, clientY: 300 })
      expect(handle.setPointerCapture).toHaveBeenCalledOnce()
      expect(document.querySelector("[data-transit-resize-cover]")).toBeTruthy()
      expect(document.head.textContent).toContain("webview, iframe { pointer-events: none !important; }")
      fireEvent.pointerMove(handle, { clientX: 500 + dx, clientY: 300 + dy })
      expect(Number(handle.getAttribute("aria-valuenow"))).toBeGreaterThan(before)
      expect(screen.getByTitle("文件编辑器")).toBe(editor)
      if (side === "top") fireEvent(window, new Event("blur"))
      else if (side === "bottom") fireEvent.pointerCancel(window)
      else fireEvent.pointerUp(window)
      expect(document.querySelector("[data-transit-resize-cover]")).toBeNull()
      expect(document.head.textContent).not.toContain("webview, iframe { pointer-events: none !important; }")
      expect(handle.releasePointerCapture).toHaveBeenCalledOnce()
    }
    const handle = screen.getByRole("separator")
    fireEvent.pointerDown(handle, { button: 0, clientX: 500, clientY: 300 })
    view.unmount()
    expect(document.querySelector("[data-transit-resize-cover]")).toBeNull()
    expect(document.head.textContent).not.toContain("webview, iframe { pointer-events: none !important; }")
  } finally { state.items = original }
})

it.each([false, true])("keeps the edge handle absolutely positioned regardless of separator CSS order (reversed=%s)", reversed => {
  const style = document.createElement("style")
  style.textContent = reversed ? transitCss + separatorCss : separatorCss + transitCss
  document.head.append(style)
  try {
    render(<TransitPanel />)
    const handle = screen.getByRole("separator")
    expect(getComputedStyle(handle).position).toBe("absolute")
    expect(getComputedStyle(handle).width).toBe("10px")
    expect(getComputedStyle(handle).left).toBe("-5px")
    const surface = document.querySelector<HTMLElement>("[data-transit-surface]")!
    expect(Number.parseFloat(getComputedStyle(surface).paddingLeft || "0")).toBe(0)
    expect(Number.parseFloat(getComputedStyle(surface).paddingRight || "0")).toBe(0)
    fireEvent.click(screen.getByRole("button", { name: "展开" }))
    expect(getComputedStyle(handle).display).toBe("none")
  } finally { style.remove() }
})


it("uses the full detached browser width without the main activity bar gutter", () => {
  setActivityBarCollapsed(false)
  try {
    render(<TransitPanel standalone />)
    const container = document.querySelector<HTMLElement>("[data-transit-container]")!
    expect(container.style.left).toBe("0px")
    expect(container.style.width).toBe("100vw")
    expect(screen.getByText("示例文本")).toBeTruthy()
  } finally { cleanup(); setActivityBarCollapsed(false) }
})
