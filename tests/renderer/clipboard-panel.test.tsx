import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ClipboardPanel } from "@/features/clipboard/components/clipboard-panel"
import type { ClipboardHistoryAPI, ClipboardState } from "@vessel/type"

const notifications = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock("@/components/ui/sonner", () => ({ toast: notifications }))
let state: ClipboardState
let changed: () => void
let shown: () => void
const api = {
  state: vi.fn(async () => state), copy: vi.fn(async () => {}), pin: vi.fn(async () => {}), remove: vi.fn(async () => {}),
  paste: vi.fn(async () => {}),
  favorite: vi.fn(async () => {}), annotate: vi.fn(async () => {}), createGroup: vi.fn(async () => {}), removeGroup: vi.fn(async () => {}),
  detail: vi.fn(async () => ({ text: "full clipboard text", files: [] })),
  clear: vi.fn(async () => {}), pause: vi.fn(async () => {}), keepOpen: vi.fn(async () => {}), close: vi.fn(async () => {}),
  onChange: vi.fn((callback: () => void) => { changed = callback; return () => {} }), onShow: vi.fn((callback: () => void) => { shown = callback; return () => {} })
} satisfies ClipboardHistoryAPI
beforeEach(() => {
  vi.useFakeTimers()
  state = { entries: [{ id: 1, kind: "text", preview: "first copied text", createdAt: Date.now(), pinned: false, size: 17, characters: 17, files: [] }, { id: 2, kind: "link", preview: "https://example.com", createdAt: Date.now(), pinned: false, size: 19, characters: 19, files: [] }], total: 2, paused: false, keepOpen: false, shortcut: "Control+V", shortcutRegistered: true }
  window.clipboardAPI = api
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { cleanup(); vi.useRealTimers() })
const ready = async () => { await act(async () => { vi.advanceTimersByTime(150) }) }

it("selects with arrows, pastes with Enter, ignores IME Enter and closes with Escape", async () => {
  render(<ClipboardPanel />)
  await ready()
  const search = screen.getByRole("searchbox", { name: "搜索剪贴板" })
  fireEvent.keyDown(search, { key: "ArrowRight" })
  await act(async () => { fireEvent.keyDown(search, { key: "Enter" }) })
  expect(api.paste).toHaveBeenCalledWith(2, false)
  fireEvent.keyDown(search, { key: "Enter", isComposing: true })
  expect(api.paste).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(search, { key: "Escape" })
  expect(api.close).toHaveBeenCalledTimes(1)
})

it("queries the backend and keeps text editing keys inside the search field", async () => {
  render(<ClipboardPanel />)
  await ready()
  const search = screen.getByRole("searchbox", { name: "搜索剪贴板" })
  fireEvent.change(search, { target: { value: "deep keyword" } })
  await ready()
  expect(api.state).toHaveBeenLastCalledWith({ query: "deep keyword", kind: undefined, pinnedOnly: false })
  fireEvent.keyDown(search, { key: "ArrowRight" })
  await act(async () => { fireEvent.keyDown(search, { key: "Enter" }) })
  expect(api.paste).toHaveBeenLastCalledWith(1, false)
  fireEvent.click(screen.getByRole("button", { name: "图片" }))
  await ready()
  expect(api.state).toHaveBeenLastCalledWith({ query: "deep keyword", kind: "image", pinnedOnly: false })
})

it("refreshes history and provides record pinning, removal and pause controls", async () => {
  render(<ClipboardPanel />)
  await ready()
  await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "固定记录" })[0]) })
  expect(api.pin).toHaveBeenCalledWith(1)
  await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "删除记录" })[0]) })
  expect(api.remove).toHaveBeenCalledWith(1)
  state = { ...state, entries: [], total: 0 }
  act(() => changed())
  await ready()
  expect(screen.getByText("复制一点内容，留在这里")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "更多操作" }))
  await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "暂停记录复制内容" })) })
  expect(api.pause).toHaveBeenCalledWith(true)
})

it("returns to the newest records and clears filters when the panel reopens", async () => {
  render(<ClipboardPanel />)
  await ready()
  const viewport = screen.getByRole("listbox", { name: "复制历史" }).closest<HTMLElement>("[data-radix-scroll-area-viewport]")!
  viewport.scrollTop = 400
  fireEvent.click(screen.getByRole("button", { name: "图片" }))
  await ready()
  act(() => shown())
  await ready()
  expect(viewport.scrollTop).toBe(0)
  expect(api.state).toHaveBeenLastCalledWith({ query: "", kind: undefined, pinnedOnly: false })
})

it("pastes on a single card click while keeping the explicit copy action copy-only", async () => {
  render(<ClipboardPanel />)
  await ready()
  await act(async () => { fireEvent.click(screen.getByText("first copied text")) })
  expect(api.paste).toHaveBeenCalledWith(1, false)
  expect(api.copy).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "复制这条记录" })[0]) })
  expect(api.copy).toHaveBeenCalledWith(1, false)
  expect(api.paste).toHaveBeenCalledTimes(1)
})

it('filters favorites and groups, previews complete text and saves notes without pasting', async () => {
  state = { ...state, groups: [{ id: 7, name: '常用回复' }] }
  render(<ClipboardPanel />)
  await ready()
  fireEvent.click(screen.getByRole('button', { name: '收藏' }))
  await ready()
  expect(api.state).toHaveBeenLastCalledWith({ query: '', kind: undefined, pinnedOnly: false, favoriteOnly: true })
  fireEvent.click(screen.getByRole('button', { name: '常用回复' }))
  await ready()
  expect(api.state).toHaveBeenLastCalledWith({ query: '', kind: undefined, pinnedOnly: false, groupId: 7 })
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: '预览与备注' })[0]) })
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(screen.getByText('full clipboard text')).toBeTruthy()
  fireEvent.change(screen.getByRole('textbox', { name: '备注' }), { target: { value: '常用话术' } })
  fireEvent.change(screen.getByRole('combobox', { name: '分组' }), { target: { value: '7' } })
  // Editing the note must not invoke the history Enter-to-paste shortcut.
  fireEvent.keyDown(screen.getByRole('textbox', { name: '备注' }), { key: 'Enter' })
  expect(api.paste).not.toHaveBeenCalled()
  await act(async () => { fireEvent.submit(screen.getByRole('button', { name: '保存' }).closest('form')!) })
  expect(api.annotate).toHaveBeenCalledWith(1, '常用话术', 7)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('creates groups in a dialog and Escape closes the dialog before the window', async () => {
  render(<ClipboardPanel />)
  await ready()
  fireEvent.click(screen.getByRole('button', { name: '新增分组' }))
  fireEvent.change(screen.getByRole('textbox', { name: '分组名称' }), { target: { value: '代码片段' } })
  await act(async () => { fireEvent.submit(screen.getByRole('button', { name: '创建' }).closest('form')!) })
  expect(api.createGroup).toHaveBeenCalledWith('代码片段')
  expect(api.paste).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '新增分组' }))
  fireEvent.keyDown(screen.getByRole('textbox', { name: '分组名称' }), { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.close).not.toHaveBeenCalled()
})

it("reports paste errors through Sonner without adding an inline error panel", async () => {
  api.paste.mockRejectedValueOnce(new Error("粘贴组件不可用"))
  render(<ClipboardPanel />)
  await ready()
  await act(async () => { fireEvent.click(screen.getByText("first copied text")) })
  expect(notifications.error).toHaveBeenCalledWith("剪贴板操作失败", { description: "粘贴组件不可用" })
  expect(screen.queryByText("粘贴组件不可用")).toBeNull()
})
