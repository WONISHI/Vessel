import { act, renderHook, waitFor, cleanup } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { FileChange } from "@vessel/type"
import { webcrypto } from "node:crypto"
import { useWorkspaceActivityTracker } from "@/components/workspace/hooks/useWorkspaceActivity"
const listeners = vi.hoisted(() => ({ current: undefined as ((changes: FileChange[]) => void) | undefined }))
vi.mock("@/components/workspace/hooks/file-changes", () => ({ useFileChanges: (callback: (changes: FileChange[]) => void) => { listeners.current = callback } }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it("backfills deeply nested edits despite existing history and keeps recording away from home", async () => {
  vi.stubGlobal("crypto", webcrypto)
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const date = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`
  const save = vi.fn().mockResolvedValue(undefined)
  window.electronAPI = {
    ...window.electronAPI,
    getAppState: vi.fn(async key => key.endsWith(":scan") ? null : { "2026-01-01": { date: "2026-01-01", create: 1, update: 5, delete: 2 } }),
    scanWorkspaceActivity: vi.fn(async () => ({ [date]: { date, create: 0, update: 1, delete: 0 } })),
    setAppState: save,
    readWorkspaceDirectory: vi.fn(async (_root, path) => {
      if (path === "/notes") return [{ type: "directory", name: "a", path: "/notes/a" }]
      if (path === "/notes/a") return [{ type: "directory", name: "b", path: "/notes/a/b" }]
      return [{ type: "file", name: "note.md", path: "/notes/a/b/note.md", mtime: yesterday.getTime() }]
    })
  } as any
  const { result } = renderHook(() => useWorkspaceActivityTracker("/notes"))
  await waitFor(() => expect(result.current.activityMap.get(date)?.update).toBe(1))
  expect(result.current.activityMap.get(date)?.update).toBe(1)
  const yesterdayTrend = result.current.monthlyData.find((day) => day.fullDate === date)!
  expect(yesterdayTrend.修改).toBe(1)
  expect(yesterdayTrend.总计).toBe(result.current.calendarData.find((day) => day.date === date)?.count)
  expect(save.mock.calls[0][1]["2026-01-01"].update).toBe(5)
  act(() => listeners.current!([{ path: "/other/note.md", type: "update" }]))
  expect(save.mock.calls.filter(([key]) => !key.endsWith(":scan"))).toHaveLength(1)
  act(() => listeners.current!([{ path: "/notes/a/b/note.md", type: "update" }]))
  await waitFor(() => expect(save.mock.calls.filter(([key]) => !key.endsWith(":scan"))).toHaveLength(2))
  const todayTrend = result.current.monthlyData.at(-1)!
  expect(todayTrend.修改).toBe(1)
  expect(todayTrend.总计).toBe(result.current.calendarData.at(-1)?.count)
})

it('shows stored activity without waiting for a background filesystem scan', async () => {
  vi.stubGlobal('crypto', webcrypto)
  let finish!: (value: any) => void
  window.electronAPI = { ...window.electronAPI, getAppState: vi.fn(async key => key.endsWith(':scan') ? null : { '2026-01-01': { date: '2026-01-01', create: 1, update: 5, delete: 2 } }), setAppState: vi.fn(async () => {}), scanWorkspaceActivity: vi.fn(() => new Promise(resolve => { finish = resolve })) } as any
  const { result, unmount } = renderHook(() => useWorkspaceActivityTracker('/notes'))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(window.electronAPI.scanWorkspaceActivity).toHaveBeenCalledOnce()
  unmount()
  finish({})
})
it('skips repeat scans within a day and ignores generated file changes', async () => {
  vi.stubGlobal('crypto', webcrypto)
  window.electronAPI = { ...window.electronAPI, getAppState: vi.fn(async key => key.endsWith(':scan') ? { at: Date.now() } : {}), setAppState: vi.fn(async () => {}), scanWorkspaceActivity: vi.fn() } as any
  const { result } = renderHook(() => useWorkspaceActivityTracker('/notes'))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(window.electronAPI.scanWorkspaceActivity).not.toHaveBeenCalled()
  act(() => listeners.current!([{ path: '/notes/dist/bundle.js', type: 'update' }]))
  expect(result.current.calendarData.at(-1)?.count).toBe(0)
})
