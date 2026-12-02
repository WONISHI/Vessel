import type { PropsWithChildren } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { BookmarkBar } from "@/pages/browser/components/bookmark-bar"
import { BookmarksSheet } from "@/pages/browser/components/bookmark-bar/components/bookmarks-sheet"
import { BOOKMARK_DRAG } from "@/pages/browser/components/bookmark-bar/components/bookmark-drag"
import { createGroup, createSubgroup, EMPTY_LAYOUT, moveToGroup, normalizeLayout, type BookmarkLayout } from "@/pages/browser/components/bookmark-bar/components/bookmark-layout"

vi.mock("@/features/layout/use-dialog-layout", () => ({ useDialogLayout: () => ({ sheetStyle: {} }) }))
vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: ({ children }: PropsWithChildren) => <div>{children}</div> }))
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000)
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() })
  vi.stubGlobal("IntersectionObserver", class { observe = vi.fn(); disconnect = vi.fn() })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const items = ["a", "b", "c"].map((name) => ({ url: `https://${name}.test/`, title: name.toUpperCase() }))
const urls = items.map((item) => item.url)
const start = normalizeLayout(EMPTY_LAYOUT, urls)
const grouped = moveToGroup(createGroup(start, "工作", "g1"), urls[1], "g1")
const transfer = (url: string) => ({ types: [BOOKMARK_DRAG], getData: (type: string) => (type === BOOKMARK_DRAG ? url : ""), setData: vi.fn(), effectAllowed: "" })

/** Applies the edit the component asked for, as the real hook would. */
const apply = (onChange: ReturnType<typeof vi.fn>, from: BookmarkLayout) => (onChange.mock.calls.at(-1)![0] as (layout: BookmarkLayout) => BookmarkLayout)(from)

it("shows a group as a folder button that opens its members", () => {
  render(<BookmarkBar items={items} layout={grouped} onLayoutChange={vi.fn()} onNavigate={vi.fn()} />)
  const folder = screen.getByRole("button", { name: /工作/ })
  expect(folder.textContent).toContain("1")
  expect(screen.queryByRole("button", { name: /^B/ })).toBeNull()
  fireEvent.click(folder)
  expect(screen.getAllByRole("button", { name: /B/ }).length).toBeGreaterThan(0)
})

it("drops a bar bookmark onto a group button to add it to the group", () => {
  const onChange = vi.fn()
  render(<BookmarkBar items={items} layout={grouped} onLayoutChange={onChange} onNavigate={vi.fn()} />)
  const folder = screen.getByRole("button", { name: /工作/ })
  fireEvent.dragOver(folder, { dataTransfer: transfer(urls[0]) })
  fireEvent.drop(folder, { dataTransfer: transfer(urls[0]) })
  expect(apply(onChange, grouped).groups[0].urls).toEqual([urls[1], urls[0]])
})

it("drops a bookmark before another one on the bar to reorder it", () => {
  const onChange = vi.fn()
  render(<BookmarkBar items={items} layout={start} onLayoutChange={onChange} onNavigate={vi.fn()} />)
  const target = screen.getAllByRole("button", { name: "A" })[0]
  fireEvent.drop(target, { dataTransfer: transfer(urls[2]) })
  expect(apply(onChange, start).bar.slice(0, 3)).toEqual([`b:${urls[2]}`, `b:${urls[0]}`, `b:${urls[1]}`])
})

it("creates a group from the bar's new-group button", () => {
  const onChange = vi.fn()
  render(<BookmarkBar items={items} layout={start} onLayoutChange={onChange} onNavigate={vi.fn()} />)
  fireEvent.click(screen.getByRole("button", { name: "新建书签分组" }))
  fireEvent.change(screen.getByLabelText("分组名称"), { target: { value: "学习" } })
  fireEvent.click(screen.getByRole("button", { name: "创建" }))
  expect(apply(onChange, start).groups.map((group) => group.name)).toEqual(["学习"])
})

it("starts collapsed in the all-bookmarks sheet and moves a dragged bookmark into the group exactly once", () => {
  const onChange = vi.fn()
  const bar = (layout: BookmarkLayout) => <BookmarkBar items={items} layout={layout} onLayoutChange={onChange} onNavigate={vi.fn()} />
  const view = render(bar(grouped))
  fireEvent.click(screen.getByRole("button", { name: "全部书签" }))
  const folder = screen.getByRole("button", { name: "展开分组 工作" })
  const section = folder.closest("section")!
  expect(folder.getAttribute("aria-expanded")).toBe("false")
  expect(within(section).queryByRole("button", { name: "打开书签 B" })).toBeNull()
  const data = transfer(urls[2])
  fireEvent.dragStart(screen.getByRole("button", { name: "打开书签 C" }), { dataTransfer: data })
  expect(data.setData).toHaveBeenCalledWith(BOOKMARK_DRAG, urls[2])
  fireEvent.dragOver(folder, { dataTransfer: data })
  fireEvent.drop(folder, { dataTransfer: data })
  expect(onChange).toHaveBeenCalledTimes(1)
  const moved = apply(onChange, grouped)
  expect(moved.groups[0].urls).toEqual([urls[1], urls[2]])
  view.rerender(bar(moved))
  expect(within(section).getByRole("button", { name: "打开书签 C" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "关闭全部书签" }))
  fireEvent.click(screen.getByRole("button", { name: "全部书签" }))
  expect(screen.getByRole("button", { name: "展开分组 工作" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "删除分组 工作" }))
  const result = apply(onChange, moved)
  expect(result.groups).toEqual([])
  expect(result.bar).toContain(`b:${urls[1]}`)
})

it("searches across groups and shows them flat", () => {
  render(<BookmarksSheet open onOpenChange={vi.fn()} items={items} layout={grouped} onLayoutChange={vi.fn()} onNavigate={vi.fn()} />)
  fireEvent.change(screen.getByLabelText("搜索书签"), { target: { value: "b.test" } })
  expect(screen.queryByRole("button", { name: "展开分组 工作" })).toBeNull()
  expect(screen.getAllByRole("button", { name: /^打开书签/ })).toHaveLength(1)
})

const groupTransfer = (id: string) => ({ types: ["application/x-vessel-bookmark-group"], getData: (type: string) => (type === "application/x-vessel-bookmark-group" ? id : ""), setData: vi.fn(), effectAllowed: "" })

it("accepts a group dragged from the all-bookmarks sheet and places it before a bar bookmark", () => {
  const onChange = vi.fn()
  render(<BookmarkBar items={items} layout={grouped} onLayoutChange={onChange} onNavigate={vi.fn()} />)
  fireEvent.drop(screen.getAllByRole("button", { name: "A" })[0], { dataTransfer: groupTransfer("g1") })
  const result = apply(onChange, grouped)
  expect(result.bar.indexOf("g:g1")).toBeLessThan(result.bar.indexOf(`b:${urls[0]}`))
})

it("drops a dragged group on empty bar space to put it last", () => {
  const onChange = vi.fn()
  const layout = { ...grouped, bar: ["g:g1", `b:${urls[0]}`, `b:${urls[2]}`] }
  const { container } = render(<BookmarkBar items={items} layout={layout} onLayoutChange={onChange} onNavigate={vi.fn()} />)
  fireEvent.drop(container.querySelector(".browser-bookmarks")!, { dataTransfer: groupTransfer("g1") })
  expect(apply(onChange, layout).bar.at(-1)).toBe("g:g1")
})

it("makes a group section in the sheet draggable", () => {
  render(<BookmarksSheet open onOpenChange={vi.fn()} items={items} layout={grouped} onLayoutChange={vi.fn()} onNavigate={vi.fn()} />)
  const header = screen.getByRole("button", { name: "展开分组 工作" }).parentElement!
  const data = groupTransfer("")
  fireEvent.dragStart(header, { dataTransfer: data })
  expect(data.setData).toHaveBeenCalledWith("application/x-vessel-bookmark-group", "g1")
})

it("creates a nested folder in the sheet and drops a bookmark only into that folder", () => {
  const onChange = vi.fn()
  const sheet = (layout: BookmarkLayout) => <BookmarksSheet open onOpenChange={vi.fn()} items={items} layout={layout} onLayoutChange={onChange} onNavigate={vi.fn()} />
  const view = render(sheet(grouped))
  fireEvent.click(screen.getByRole("button", { name: "在 工作 中新建子分组" }))
  fireEvent.change(screen.getByLabelText("分组名称"), { target: { value: "项目资料" } })
  fireEvent.click(screen.getByRole("button", { name: "创建" }))
  const created = apply(onChange, grouped)
  expect(created.groups[1]).toMatchObject({ name: "项目资料", parentId: "g1", urls: [] })
  expect(created.bar).not.toContain(`g:${created.groups[1].id}`)
  view.rerender(sheet(created))
  const root = screen.getByRole("button", { name: "折叠分组 工作" }).closest("section")!
  const child = within(root).getByRole("button", { name: "展开分组 项目资料" })
  onChange.mockClear()
  fireEvent.dragOver(child, { dataTransfer: transfer(urls[0]) })
  fireEvent.drop(child, { dataTransfer: transfer(urls[0]) })
  const moved = apply(onChange, created)
  expect(onChange).toHaveBeenCalledOnce()
  expect(moved.groups.map((group) => group.urls)).toEqual([[urls[1]], [urls[0]]])
  view.rerender(sheet(moved))
  expect(within(child.closest("section")!).getByRole("button", { name: "打开书签 A" })).toBeTruthy()
})

it("shows nested folders inside the bar popup with the parent counting descendant bookmarks", () => {
  const layout = moveToGroup(createSubgroup(grouped, "g1", "项目资料", "child"), urls[0], "child")
  render(<BookmarkBar items={items} layout={layout} onNavigate={vi.fn()} />)
  const parent = screen.getByRole("button", { name: /工作\s*2/ })
  expect(screen.queryByText("项目资料")).toBeNull()
  fireEvent.click(parent)
  expect(screen.getByText("项目资料").closest("summary")).toBeTruthy()
})

it("passes the bookmark bar site color to portalled sheets and group dialogs", () => {
  const props = { items, layout: start, onLayoutChange: vi.fn(), onNavigate: vi.fn(), siteColor: "#38658b" }
  const view = render(<BookmarkBar {...props} />)
  fireEvent.click(screen.getByRole("button", { name: "全部书签" }))
  const sheet = screen.getByRole("dialog")
  expect(sheet.style.getPropertyValue("--browser-site-color")).toBe("#38658b")
  fireEvent.click(within(sheet).getByRole("button", { name: "新建分组" }))
  const dialog = screen.getByRole("dialog", { name: "新建分组" })
  expect(dialog.style.getPropertyValue("--browser-site-color")).toBe("#38658b")
  view.rerender(<BookmarkBar {...props} siteColor="#a34672" />)
  expect(sheet.style.getPropertyValue("--browser-site-color")).toBe("#a34672")
  expect(dialog.style.getPropertyValue("--browser-site-color")).toBe("#a34672")
})
