import { expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({ send: vi.fn(), listeners: new Set<() => void>() }))
vi.mock("electron", () => ({ ipcRenderer: {
  send: state.send,
  on: (_channel: string, listener: () => void) => state.listeners.add(listener),
  removeListener: (_channel: string, listener: () => void) => state.listeners.delete(listener)
} }))
import { onPageFullscreenShortcut } from "../../src/preload/page-fullscreen-shortcut"

it("enables native input only while an eligible controller is subscribed, coalescing handoffs", async () => {
  const first = vi.fn(), second = vi.fn()
  const offFirst = onPageFullscreenShortcut(first)
  const offSecond = onPageFullscreenShortcut(second)
  await Promise.resolve()
  expect(state.send.mock.calls).toEqual([["app:page-fullscreen-shortcut-enabled", true]])
  state.listeners.forEach(listener => listener())
  expect(first).toHaveBeenCalledOnce()
  expect(second).toHaveBeenCalledOnce()
  offFirst(); offFirst()
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("app:page-fullscreen-shortcut-enabled", true)
  offSecond()
  const offNext = onPageFullscreenShortcut(first)
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("app:page-fullscreen-shortcut-enabled", true)
  offNext()
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("app:page-fullscreen-shortcut-enabled", false)
  expect(state.listeners.size).toBe(0)
})
