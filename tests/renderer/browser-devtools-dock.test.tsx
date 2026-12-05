import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useDevtoolsDock } from "@/pages/browser/components/browser-page/hooks/use-devtools-dock"

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

function mockStore(saved: unknown = null) {
  const store = { get: vi.fn().mockResolvedValue(saved), set: vi.fn().mockResolvedValue(undefined) }
  vi.stubGlobal("electronAPI", { localState: store })
  return store
}

it("restores the Node Store dock and persists a changed position across remounts", async () => {
  const store = mockStore("right")
  const hook = renderHook(useDevtoolsDock)
  await waitFor(() => expect(hook.result.current[0]).toBe("right"))
  expect(store.set).not.toHaveBeenCalled()
  act(() => hook.result.current[1]("left"))
  expect(store.set).toHaveBeenCalledWith("browser-devtools-dock", "left")
  hook.unmount()
  store.get.mockResolvedValue("left")
  const reopened = renderHook(useDevtoolsDock)
  await waitFor(() => expect(reopened.result.current[0]).toBe("left"))
})

it("persists and restores top docking", async () => {
  const store = mockStore("bottom")
  const hook = renderHook(useDevtoolsDock)
  await waitFor(() => expect(store.get).toHaveBeenCalled())
  act(() => hook.result.current[1]("top"))
  expect(hook.result.current[0]).toBe("top")
  expect(store.set).toHaveBeenCalledWith("browser-devtools-dock", "top")
  hook.unmount()
  store.get.mockResolvedValue("top")
  const reopened = renderHook(useDevtoolsDock)
  await waitFor(() => expect(reopened.result.current[0]).toBe("top"))
})

it("migrates the old localStorage preference once", async () => {
  localStorage.setItem("browser-devtools-dock", "detached")
  const store = mockStore()
  const hook = renderHook(useDevtoolsDock)
  await waitFor(() => expect(hook.result.current[0]).toBe("detached"))
  expect(store.set).toHaveBeenCalledWith("browser-devtools-dock", "detached")
  await waitFor(() => expect(localStorage.getItem("browser-devtools-dock")).toBeNull())
})

it("keeps a user selection when an older startup read arrives late", async () => {
  const store = mockStore()
  let resolve!: (value: unknown) => void
  store.get.mockReturnValue(new Promise(done => { resolve = done }))
  const hook = renderHook(useDevtoolsDock)
  act(() => hook.result.current[1]("right"))
  await act(async () => resolve("left"))
  expect(hook.result.current[0]).toBe("right")
  expect(store.set).toHaveBeenCalledExactlyOnceWith("browser-devtools-dock", "right")
})

it("uses bottom for invalid saved values", async () => {
  const store = mockStore("invalid")
  renderHook(useDevtoolsDock)
  await waitFor(() => expect(store.set).toHaveBeenCalledWith("browser-devtools-dock", "bottom"))
})
