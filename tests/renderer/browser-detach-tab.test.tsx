import { useRef } from "react"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useBrowserWindows } from "@/pages/browser/use-browser-windows"
import { useDetachTab } from "@/pages/browser/use-detach-tab"
import { newTab, type Tab } from "@/pages/browser/components/index-shared"
import { toast } from "@/components/ui/sonner"

vi.mock('@/components/ui/sonner', () => ({ toast: { error: vi.fn() } }))
const a = { ...newTab(), id: 'a', url: 'https://a.test/', title: 'A' }, b = { ...newTab(), id: 'b', url: 'https://b.test/', title: 'B' }
const setInput = vi.fn(), setSplit = vi.fn(), setDevtoolsOpen = vi.fn()
function useHarness(tabs: Tab[] = [a, b]) {
  const windows = useBrowserWindows({ tabs, activeId: tabs[0].id })
  const views = useRef(new Map(tabs.map(tab => [tab.id, { isConnected: true, getWebContentsId: () => tab.id === 'a' ? 11 : 22 }])))
  useDetachTab({ ...windows, tab: windows.tabs.find(tab => tab.id === windows.active)!, views, setActive: windows.setActiveId, setInput, setSplit, setDevtoolsOpen } as any)
  return windows
}
beforeEach(() => { vi.stubGlobal('electronAPI', { detachBrowserTab: vi.fn(async () => {}), closeBrowserPrivateSession: vi.fn(async () => {}) }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const detach = () => act(() => window.dispatchEvent(new Event('vessel-browser-detach-tab')))

it('moves only the captured tab after success and preserves tabs added or selected during startup', async () => {
  let finish!: () => void
  window.electronAPI.detachBrowserTab = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
  const { result } = renderHook(() => useHarness())
  detach(); detach()
  expect(window.electronAPI.detachBrowserTab).toHaveBeenCalledOnce()
  expect(window.electronAPI.detachBrowserTab).toHaveBeenCalledWith(expect.objectContaining({ guestId: 11, tab: expect.objectContaining({ id: 'a', url: a.url }) }))
  expect(result.current.tabs).toEqual([a, b])
  const added = { ...newTab(), id: 'added' }
  act(() => { result.current.setTabs(tabs => [...tabs, added]); result.current.setActiveId(b.id) })
  await act(async () => finish())
  expect(result.current.tabs).toEqual([b, added])
  expect(result.current.active).toBe(b.id)
  expect(setInput).not.toHaveBeenCalled()
})
it('preserves the original tab when opening a new window fails and allows retry', async () => {
  window.electronAPI.detachBrowserTab = vi.fn().mockRejectedValueOnce(new Error('failed')).mockResolvedValue(undefined)
  const { result } = renderHook(() => useHarness())
  detach()
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(result.current.tabs).toEqual([a, b])
  detach()
  await waitFor(() => expect(result.current.tabs).toEqual([b]))
  expect(result.current.active).toBe(b.id)
})
it('keeps a blank tab in the original browser when its only tab is transferred', async () => {
  const { result } = renderHook(() => useHarness([a]))
  detach()
  await waitFor(() => expect(result.current.tabs[0].id).not.toBe(a.id))
  expect(result.current.tabs).toHaveLength(1)
  expect(result.current.tabs[0].url).toBe('')
  expect(result.current.active).toBe(result.current.tabs[0].id)
})
