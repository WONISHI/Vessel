import type { PropsWithChildren } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { BookmarksSheet } from "@/pages/browser/components/bookmark-bar/components/bookmarks-sheet"
import { bookmarkKey, parseBookmarkHtml } from "@/pages/browser/components/bookmark-bar/components/bookmark-import"

vi.mock("@/features/layout/use-dialog-layout", () => ({ useDialogLayout: () => ({ sheetStyle: {} }) }))
vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: ({ children }: PropsWithChildren) => <div>{children}</div> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const exported = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
<DT><H3>Folder</H3><DL><p>
<DT><A HREF="https://a.example/page">Alpha</A>
<DT><A HREF="https://b.example">  </A>
</DL><p>
<DT><A HREF="javascript:alert(1)">Bad</A>
<DT><A HREF="https://a.example/page">Duplicate</A>
<DT><A HREF="ftp://c.example">Ftp</A>
</DL>`

it("flattens folders, keeps only unique http(s) links and falls back to the host as title", () => {
  expect(parseBookmarkHtml(exported)).toEqual([{ url: "https://a.example/page", title: "Alpha" }, { url: "https://b.example", title: "b.example" }])
  expect(parseBookmarkHtml("<p>nothing</p>")).toEqual([])
  expect(bookmarkKey("https://a.example")).toBe(bookmarkKey("https://a.example/"))
})

const many = Array.from({ length: 150 }, (_, index) => ({ title: `Site ${index}`, url: `https://site${index}.example/` }))

it("renders bookmarks lazily as the sentinel scrolls into view", async () => {
  const callbacks = new Set<(entries: { isIntersecting: boolean }[]) => void>()
  vi.stubGlobal("IntersectionObserver", class {
    private callback: (entries: { isIntersecting: boolean }[]) => void
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { this.callback = callback }
    observe() { callbacks.add(this.callback) }
    disconnect() { callbacks.delete(this.callback) }
  })
  const reveal = (entries: { isIntersecting: boolean }[]) => { for (const callback of [...callbacks]) callback(entries) }
  render(<BookmarksSheet open onOpenChange={vi.fn()} items={many} onNavigate={vi.fn()} />)
  expect(screen.getAllByRole("button", { name: /^打开书签/ })).toHaveLength(60)
  await act(async () => { reveal([{ isIntersecting: true }]) })
  expect(screen.getAllByRole("button", { name: /^打开书签/ })).toHaveLength(120)
  fireEvent.change(screen.getByLabelText("搜索书签"), { target: { value: "site14" } })
  expect(screen.getAllByRole("button", { name: /^打开书签/ }).length).toBeLessThan(20)
})

it("imports only bookmarks that are not already saved and reports the result", async () => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} })
  const onImport = vi.fn()
  render(<BookmarksSheet open onOpenChange={vi.fn()} items={[{ title: "Alpha", url: "https://a.example/page" }]} onNavigate={vi.fn()} onImport={onImport} />)
  const file = new File([exported], "bookmarks.html", { type: "text/html" })
  fireEvent.change(screen.getByLabelText("书签文件"), { target: { files: [file] } })
  await waitFor(() => expect(onImport).toHaveBeenCalledWith([{ url: "https://b.example", title: "b.example" }]))
})

it("navigates, closes and offers delete from the list", () => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} })
  const navigate = vi.fn(), close = vi.fn(), remove = vi.fn()
  render(<BookmarksSheet open onOpenChange={close} items={[{ title: "Alpha", url: "https://a.example/" }]} onNavigate={navigate} onRemove={remove} />)
  fireEvent.click(screen.getByRole("button", { name: "删除书签" }))
  expect(remove).toHaveBeenCalledWith("https://a.example/")
  fireEvent.click(screen.getByRole("button", { name: "打开书签 Alpha" }))
  expect(navigate).toHaveBeenCalledWith("https://a.example/")
  expect(close).toHaveBeenCalledWith(false)
})
