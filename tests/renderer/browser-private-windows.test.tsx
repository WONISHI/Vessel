import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { newTab } from "@/pages/browser/components/index-shared"
import { useBrowserWindows } from "@/pages/browser/use-browser-windows"
import { useBrowserState } from "@/pages/browser/components/browser-page/hooks/use-browser-state"
import { BROWSER_TABS_KEY, BROWSER_ACTIVE_TAB_KEY } from "@/pages/browser/components/index-shared"
import { setStandaloneBrowserState } from "@/pages/browser/standalone-state"

vi.mock("@vessel/react-router", () => ({ useRouter: () => ({}) }))
const recoveryToast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn() }))
vi.mock("@/components/ui/sonner", () => ({ toast: recoveryToast }))
const localValues = new Map<string, unknown>()
const localState = {
  get: vi.fn(async (key: string) => localValues.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => { localValues.set(key, value) })
}
const create = vi.fn(async () => "vessel-private-test")
const close = vi.fn(async () => {})
beforeEach(() => {
  localStorage.clear()
  localValues.clear()
  recoveryToast.mockImplementation(() => recoveryToast.mock.calls.length)
  vi.stubGlobal("electronAPI", { localState, createBrowserPrivateSession: create, closeBrowserPrivateSession: close,
    onBrowserDevtoolsClosed: () => () => {}, syncBrowserBookmarks: vi.fn(async () => {}) })
})
afterEach(() => { cleanup(); setStandaloneBrowserState(undefined); vi.unstubAllGlobals(); vi.clearAllMocks() })
const user = { ...newTab(), id: "user-tab", url: "https://user.example/", title: "User" }
it.each([undefined, 'vessel-private-shared'])('starts with only the transferred tab without overwriting the main saved collection (private=%s)', (privatePartition) => {
  const saved = JSON.stringify([user])
  localStorage.setItem(BROWSER_TABS_KEY, saved)
  localStorage.setItem(BROWSER_ACTIVE_TAB_KEY, user.id)
  setStandaloneBrowserState({ tab: { id: 'moved', url: 'https://moved.test/', title: 'Moved', zoom: 1.3 }, privatePartition })
  const { result } = renderHook(() => useBrowserState(false))
  expect(result.current.tabs).toHaveLength(1)
  expect(result.current.tabs[0]).toMatchObject({ id: 'moved', url: 'https://moved.test/', zoom: 1.3 })
  expect(result.current.incognito).toBe(Boolean(privatePartition))
  if (privatePartition) expect(result.current.privateWindow?.partition).toBe(privatePartition)
  act(() => result.current.setTabs(tabs => tabs.map(tab => ({ ...tab, url: 'https://navigated.test/' }))))
  expect(localStorage.getItem(BROWSER_TABS_KEY)).toBe(saved)
  expect(localStorage.getItem(BROWSER_ACTIVE_TAB_KEY)).toBe(user.id)
  expect(localState.set).not.toHaveBeenCalled()
})
it.each([true, false])('retains the console open state (%s) through private-window switches', async (open) => {
  const { result } = renderHook(() => useBrowserState(false))
  act(() => result.current.setDevtoolsOpen(open))
  await act(() => result.current.enterIncognito())
  expect(result.current.devtoolsOpen).toBe(open)
  act(() => result.current.switchUserWindow())
  expect(result.current.devtoolsOpen).toBe(open)
  await act(() => result.current.enterIncognito())
  await act(() => result.current.closeIncognito())
  expect(result.current.devtoolsOpen).toBe(open)
})
it("retains both collections across switches, then destroys private tabs and starts fresh", async () => {
  const { result } = renderHook(() => useBrowserWindows({ tabs: [user], activeId: user.id }))
  await act(() => result.current.enterIncognito())
  const firstPrivateId = result.current.active
  expect(result.current.tabs).toHaveLength(1)
  expect(result.current.tabs[0]).toMatchObject({ title: "新标签页", url: "" })
  const privateTab = { ...newTab(), url: "https://private.example/", title: "Private" }
  act(() => { result.current.setTabs(tabs => [...tabs, privateTab]); result.current.setActiveId(privateTab.id) })
  act(() => result.current.switchUserWindow())
  expect(result.current.tabs).toEqual([user])
  expect(result.current.active).toBe(user.id)
  expect(result.current.allTabs).toHaveLength(3)
  await act(() => result.current.enterIncognito())
  expect(create).toHaveBeenCalledTimes(1)
  expect(result.current.active).toBe(privateTab.id)
  expect(result.current.tabs[0].id).toBe(firstPrivateId)
  act(() => result.current.setAllTabs(tabs => tabs.map(tab => tab.id === user.id ? { ...tab, title: "Loaded in background" } : tab)))
  await act(() => result.current.closeIncognito())
  expect(close).toHaveBeenCalledTimes(1)
  expect(result.current.incognito).toBe(false)
  expect(result.current.privateWindow).toBeUndefined()
  expect(result.current.tabs[0].title).toBe("Loaded in background")
  await act(() => result.current.enterIncognito())
  expect(result.current.tabs).toHaveLength(1)
  expect(result.current.tabs[0].id).not.toBe(firstPrivateId)
})
it("persists only user tabs and active ID while private tabs navigate", async () => {
  localStorage.setItem(BROWSER_TABS_KEY, JSON.stringify([user]))
  localStorage.setItem(BROWSER_ACTIVE_TAB_KEY, user.id)
  const { result } = renderHook(() => useBrowserState(false))
  await act(() => result.current.enterIncognito())
  act(() => result.current.setTabs(tabs => tabs.map(tab => ({ ...tab, url: "https://secret.example/", title: "Secret" }))))
  expect(localStorage.getItem(BROWSER_TABS_KEY)).not.toContain("secret")
  expect(localStorage.getItem(BROWSER_ACTIVE_TAB_KEY)).toBe(user.id)
  expect(result.current.userWindow.tabs[0].url).toBe(user.url)
  await act(() => result.current.closeIncognito())
})
it("keeps the user window intact if private session creation fails", async () => {
  create.mockRejectedValueOnce(new Error("failed"))
  const { result } = renderHook(() => useBrowserWindows({ tabs: [user], activeId: user.id }))
  await act(async () => { await expect(result.current.enterIncognito()).rejects.toThrow("failed") })
  expect(result.current.incognito).toBe(false)
  expect(result.current.tabs).toEqual([user])
})

it("prepares the private session before animating first entry and reuses transitions when switching windows", async () => {
  let prepared!: (partition: string) => void
  create.mockImplementationOnce(() => new Promise(resolve => { prepared = resolve }))
  const start = vi.fn((update: () => Promise<void>) => {
    const done = Promise.resolve().then(update)
    return { updateCallbackDone: done, ready: done, finished: done, skipTransition: vi.fn() }
  })
  Object.defineProperty(document, "startViewTransition", { configurable: true, value: start })
  vi.stubGlobal("matchMedia", () => ({ matches: false }))
  const page = renderHook(() => useBrowserState(true))
  try {
    act(() => page.result.current.setFindOpen(true))
    let entering!: Promise<void>
    act(() => { entering = page.result.current.enterIncognito() })
    expect(start).not.toHaveBeenCalled()
    expect(page.result.current.incognito).toBe(false)
    await waitFor(() => expect(prepared).toBeTypeOf("function"))
    await act(async () => { prepared("private-animation-test"); await entering })
    expect(start).toHaveBeenCalledTimes(1)
    expect(page.result.current.incognito).toBe(true)
    expect(page.result.current.findOpen).toBe(false)
    await act(async () => { page.result.current.switchUserWindow(); await Promise.resolve() })
    expect(start).toHaveBeenCalledTimes(2)
    expect(page.result.current.incognito).toBe(false)
    await act(async () => { await page.result.current.enterIncognito() })
    expect(start).toHaveBeenCalledTimes(3)
    expect(create).toHaveBeenCalledOnce()
    expect(page.result.current.incognito).toBe(true)
  } finally {
    await act(async () => { await page.result.current.closeIncognito() })
    page.unmount()
    delete (document as Document & { startViewTransition?: unknown }).startViewTransition
  }
})


it("disposes a prepared session when a superseded transition never commits it", async () => {
  const page = renderHook(() => useBrowserWindows({ tabs: [user], activeId: user.id }))
  await act(async () => { await page.result.current.enterIncognito(vi.fn(async () => undefined)) })
  expect(close).toHaveBeenCalledOnce()
  expect(page.result.current.incognito).toBe(false)
  expect(page.result.current.privateWindow).toBeUndefined()
})

it("offers private tabs after restarting and restores them only on request into a fresh session", async () => {
  const first = renderHook(() => useBrowserWindows({ tabs: [user], activeId: user.id }))
  await act(() => first.result.current.enterIncognito())
  const secrets = ["one", "two"].map(name => ({ ...newTab(), url: `https://${name}.secret/`, title: name }))
  act(() => { first.result.current.setTabs(secrets); first.result.current.setActiveId(secrets[1].id) })
  expect(localValues.get("browser-private-tabs")).toMatchObject({ active: secrets[1].id, tabs: secrets.map(({ id, url, title }) => ({ id, url, title })) })
  first.unmount()
  const second = renderHook(() => useBrowserWindows({ tabs: [user], activeId: user.id }))
  expect(recoveryToast).not.toHaveBeenCalled()
  await act(() => second.result.current.enterIncognito())
  expect(second.result.current.tabs[0].url).toBe("")
  expect(recoveryToast).toHaveBeenCalledOnce()
  const options = recoveryToast.mock.calls[0][1]
  expect(options.description).toContain("2")
  act(() => options.action.onClick())
  expect(second.result.current.tabs.map(tab => tab.url)).toEqual(secrets.map(tab => tab.url))
  expect(second.result.current.active).toBe(second.result.current.tabs[1].id)
  expect(second.result.current.tabs[0].id).not.toBe(secrets[0].id)
  expect(second.result.current.userWindow.tabs).toEqual([user])
  await act(() => second.result.current.closeIncognito())
  expect(localValues.get("browser-private-tabs")).toBeNull()
})

it("discards recovery on decline and ignores an old restore action after closing", async () => {
  localValues.set("browser-private-tabs", { tabs: [{ id: "old", url: "https://secret.example/", title: "Secret" }], active: "old" })
  const page = renderHook(() => useBrowserWindows({ tabs: [user], activeId: user.id }))
  await act(() => page.result.current.enterIncognito())
  const options = recoveryToast.mock.calls[0][1]
  act(() => options.cancel.onClick())
  expect(localValues.get("browser-private-tabs")).toBeNull()
  act(() => options.action.onClick())
  expect(page.result.current.tabs[0].url).toBe("")
  await act(() => page.result.current.closeIncognito())
  await act(() => page.result.current.enterIncognito())
  act(() => options.action.onClick())
  expect(page.result.current.tabs[0].url).toBe("")
  expect(recoveryToast).toHaveBeenCalledOnce()
})

it("hides recovery on page exit and offers it again only after explicitly entering incognito", async () => {
  const saved = { tabs: [{ id: "old", url: "https://secret.example/", title: "Secret" }], active: "old" }
  localValues.set("browser-private-tabs", saved)
  const page = renderHook(({ visible }) => useBrowserState(visible), { initialProps: { visible: true } })
  await act(() => page.result.current.enterIncognito())
  const firstOptions = recoveryToast.mock.calls[0][1]
  const firstId = recoveryToast.mock.results[0].value

  page.rerender({ visible: false })
  expect(recoveryToast.dismiss).toHaveBeenCalledWith(firstId)
  // Even a delayed dismiss callback from the hidden toast cannot discard the snapshot.
  act(() => firstOptions.onDismiss())
  expect(localValues.get("browser-private-tabs")).toEqual(saved)
  page.rerender({ visible: true })
  expect(recoveryToast).toHaveBeenCalledOnce()

  await act(() => page.result.current.enterIncognito())
  expect(recoveryToast).toHaveBeenCalledTimes(2)
  expect(create).toHaveBeenCalledOnce()
  act(() => firstOptions.onDismiss())
  expect(localValues.get("browser-private-tabs")).toEqual(saved)
  act(() => recoveryToast.mock.calls[1][1].action.onClick())
  expect(page.result.current.tabs.map(tab => tab.url)).toEqual(["https://secret.example/"])
  await act(() => page.result.current.enterIncognito())
  expect(recoveryToast).toHaveBeenCalledTimes(2)
})

it("hides recovery when switching to the user window and reopens it without duplication", async () => {
  localValues.set("browser-private-tabs", { tabs: [{ id: "old", url: "https://secret.example/" }] })
  const page = renderHook(() => useBrowserWindows({ tabs: [user], activeId: user.id }))
  await act(() => page.result.current.enterIncognito())
  await act(() => page.result.current.enterIncognito())
  expect(recoveryToast).toHaveBeenCalledOnce()
  act(() => page.result.current.switchUserWindow())
  expect(recoveryToast.dismiss).toHaveBeenCalledWith(recoveryToast.mock.results[0].value)
  await act(() => page.result.current.enterIncognito())
  expect(recoveryToast).toHaveBeenCalledTimes(2)
  act(() => recoveryToast.mock.calls[1][1].onDismiss())
  expect(localValues.get("browser-private-tabs")).toBeNull()
  await act(() => page.result.current.enterIncognito())
  expect(recoveryToast).toHaveBeenCalledTimes(2)
})

it("keeps recovery pending if navigation hides the browser while the private session is being prepared", async () => {
  const saved = { tabs: [{ id: "old", url: "https://secret.example/" }] }
  localValues.set("browser-private-tabs", saved)
  let prepared!: (partition: string) => void
  create.mockImplementationOnce(() => new Promise(resolve => { prepared = resolve }))
  const page = renderHook(({ visible }) => useBrowserWindows({ tabs: [user], activeId: user.id }, visible), { initialProps: { visible: true } })
  let entering!: Promise<void>
  act(() => { entering = page.result.current.enterIncognito() })
  await waitFor(() => expect(prepared).toBeTypeOf("function"))
  page.rerender({ visible: false })
  await act(async () => { prepared("private-late"); await entering })
  expect(recoveryToast).not.toHaveBeenCalled()
  expect(localValues.get("browser-private-tabs")).toEqual(saved)
  page.rerender({ visible: true })
  expect(recoveryToast).not.toHaveBeenCalled()
  await act(() => page.result.current.enterIncognito())
  expect(recoveryToast).toHaveBeenCalledOnce()
})
