import { afterEach, beforeEach, expect, it, vi } from "vitest"

const state = new Map<string, unknown>()
const setAppState = vi.fn(async (key: string, value: unknown) => { state.set(key, value) })
beforeEach(() => {
  vi.resetModules()
  sessionStorage.clear()
  state.clear()
  setAppState.mockClear()
  vi.stubGlobal("electronAPI", { localState: { get: async (key: string) => state.get(key) ?? null, set: setAppState } })
})
afterEach(() => vi.unstubAllGlobals())

it("saves the opened projects to the main process's local state so they survive a restart", async () => {
  const { rememberOpenedResourceProject } = await import("@/pages/resources/opened-projects")
  rememberOpenedResourceProject({ name: "A", path: "/a" })
  rememberOpenedResourceProject({ name: "B", path: "/b" })
  await vi.waitFor(() => expect(setAppState).toHaveBeenCalledTimes(2))
  expect(state.get("resource-open-projects")).toEqual([{ name: "A", path: "/a" }, { name: "B", path: "/b" }])
})

it("restores the saved projects in a fresh window and keeps the ones opened since", async () => {
  state.set("resource-open-projects", [{ name: "Old", path: "/old" }, { name: "Dup", path: "/dup" }])
  const { rememberOpenedResourceProject, isOpenedResourceProject } = await import("@/pages/resources/opened-projects")
  rememberOpenedResourceProject({ name: "Dup", path: "/dup" })
  await vi.waitFor(() => expect(setAppState).toHaveBeenCalled())
  expect(isOpenedResourceProject("/old")).toBe(true)
  expect(state.get("resource-open-projects")).toEqual([{ name: "Old", path: "/old" }, { name: "Dup", path: "/dup" }])
})

it("never replaces the stored list with a shorter one when a project is opened before it loaded", async () => {
  state.set("resource-open-projects", [{ name: "Old", path: "/old" }])
  const { rememberOpenedResourceProject } = await import("@/pages/resources/opened-projects")
  rememberOpenedResourceProject({ name: "New", path: "/new" })
  await vi.waitFor(() => expect(setAppState).toHaveBeenCalled())
  expect((state.get("resource-open-projects") as { path: string }[]).map((item) => item.path)).toEqual(["/old", "/new"])
})

it("tolerates a missing or failing local state", async () => {
  vi.stubGlobal("electronAPI", { localState: { get: async () => { throw new Error("offline") }, set: async () => { throw new Error("offline") } } })
  const { rememberOpenedResourceProject, isOpenedResourceProject } = await import("@/pages/resources/opened-projects")
  rememberOpenedResourceProject({ name: "A", path: "/a" })
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(isOpenedResourceProject("/a")).toBe(true)
})
