import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useBookmarkLayout } from "@/pages/browser/use-bookmark-layout"
import { createGroup, createSubgroup, type BookmarkLayout } from "@/pages/browser/components/bookmark-bar/components/bookmark-layout"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("follows the auto-group setting and restores nested and automatic groups from app state", async () => {
  const first = "https://example.test/1", second = "https://example.test/2", third = "https://example.test/3"
  const items = [first, second].map((url) => ({ url }))
  let enabled = false, stored: BookmarkLayout | null = null
  const setAppState = vi.fn(async (_key: string, layout: BookmarkLayout) => { stored = layout })
  vi.stubGlobal("electronAPI", {
    getAppState: async () => stored,
    getSettings: async () => ({ browserGroupBookmarksSameDomain: enabled }),
    setAppState
  })
  const mount = () => renderHook(({ bookmarks }) => useBookmarkLayout(bookmarks, true), { initialProps: { bookmarks: items } })
  const hook = mount()
  await waitFor(() => expect(hook.result.current.layoutReady).toBe(true))
  expect(hook.result.current.layout.groups).toEqual([])
  act(() => {
    enabled = true
    window.dispatchEvent(new Event("vessel:settings-saved"))
  })
  await waitFor(() => expect(hook.result.current.layout.groups[0]).toMatchObject({ domain: "example.test", urls: [first, second] }))
  act(() => hook.result.current.editLayout((layout) => createSubgroup(createGroup(layout, "手动", "manual"), "manual", "子分组", "child")))
  await waitFor(() => expect(stored?.groups).toContainEqual(expect.objectContaining({ id: "child", parentId: "manual" })))
  const saved = stored
  hook.unmount()

  enabled = false
  const restored = mount()
  await waitFor(() => expect(restored.result.current.layout).toEqual(saved))
  restored.rerender({ bookmarks: [...items, { url: third }] })
  expect(restored.result.current.layout.groups[0].urls).toEqual([first, second])
  expect(restored.result.current.layout.bar).toContain(`b:${third}`)
  act(() => {
    enabled = true
    window.dispatchEvent(new Event("vessel:settings-saved"))
  })
  await waitFor(() => expect(stored?.groups[0].urls).toEqual([first, second, third]))
})

it("saves an empty nested layout even when no bookmarks exist", async () => {
  const setAppState = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("electronAPI", { getAppState: async () => null, setAppState })
  const { result } = renderHook(() => useBookmarkLayout([], true))
  await waitFor(() => expect(result.current.layoutReady).toBe(true))
  act(() => result.current.editLayout((layout) => createSubgroup(createGroup(layout, "父分组", "parent"), "parent", "子分组", "child")))
  await waitFor(() => expect(setAppState).toHaveBeenLastCalledWith("browser-bookmark-layout", expect.objectContaining({
    groups: [{ id: "parent", name: "父分组", urls: [] }, { id: "child", name: "子分组", urls: [], parentId: "parent" }], bar: ["g:parent"]
  })))
})
