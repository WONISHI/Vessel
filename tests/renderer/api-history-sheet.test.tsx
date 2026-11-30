import type { PropsWithChildren } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ApiHistorySheet } from "@/pages/postman/components/api-history-sheet"
import type { ApiHistoryRecord } from "@vessel/type"

vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: ({ children }: PropsWithChildren) => <div>{children}</div> }))
const deleteHistoryRequest = vi.fn().mockResolvedValue(undefined)
const clearHistory = vi.fn().mockResolvedValue(undefined)
beforeEach(() => { vi.stubGlobal("electronAPI", { apiClient: { deleteHistoryRequest, clearHistory } }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); deleteHistoryRequest.mockClear(); clearHistory.mockClear() })

const now = Date.now()
const entry = (id: number, method: string, url: string, status = 200, createdAt = now): ApiHistoryRecord => ({ id, method, url, status, createdAt } as ApiHistoryRecord)
const history = [entry(1, "POST", "https://api.test/a"), entry(2, "GET", "https://api.test/b", 404), entry(3, "POST", "https://api.test/a", 200, now - 1000)]

it("lists history deduplicated and grouped by day, searches, and reopens an entry", () => {
  const onOpen = vi.fn(), onOpenChange = vi.fn()
  render(<ApiHistorySheet open onOpenChange={onOpenChange} history={history} loading={false} onOpen={onOpen} onChange={vi.fn()} />)
  expect(screen.getByText("今天")).toBeTruthy()
  expect(screen.getAllByRole("button", { name: /^打开 / })).toHaveLength(2)
  fireEvent.change(screen.getByLabelText("搜索历史 URL"), { target: { value: "/b" } })
  expect(screen.getAllByRole("button", { name: /^打开 / })).toHaveLength(1)
  fireEvent.click(screen.getByRole("button", { name: "打开 GET https://api.test/b" }))
  expect(onOpen).toHaveBeenCalledWith(history[1])
  expect(onOpenChange).toHaveBeenCalledWith(false)
})

it("shows a loading placeholder instead of the empty hint, then the empty hint once loaded", () => {
  const view = render(<ApiHistorySheet open onOpenChange={vi.fn()} history={[]} loading onOpen={vi.fn()} onChange={vi.fn()} />)
  expect(screen.getByRole("status", { name: "正在加载历史…" })).toBeTruthy()
  expect(screen.queryByText("暂无请求历史")).toBeNull()
  view.rerender(<ApiHistorySheet open onOpenChange={vi.fn()} history={[]} loading={false} onOpen={vi.fn()} onChange={vi.fn()} />)
  expect(screen.getByText("暂无请求历史")).toBeTruthy()
})

it("deletes one entry and clears everything after confirmation", async () => {
  const onChange = vi.fn()
  render(<ApiHistorySheet open onOpenChange={vi.fn()} history={history} loading={false} onOpen={vi.fn()} onChange={onChange} />)
  fireEvent.click(screen.getAllByRole("button", { name: "删除这条历史" })[1])
  await waitFor(() => expect(deleteHistoryRequest).toHaveBeenCalledWith("GET", "https://api.test/b"))
  fireEvent.click(screen.getByRole("button", { name: "清空历史" }))
  fireEvent.click(await screen.findByRole("button", { name: "清空" }))
  await waitFor(() => expect(clearHistory).toHaveBeenCalledOnce())
})
