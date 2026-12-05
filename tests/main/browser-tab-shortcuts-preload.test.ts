import { expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({ send: vi.fn(), listeners: new Set<(...args: any[]) => void>() }))
vi.mock("electron", () => ({ ipcRenderer: {
  send: state.send,
  on: (_channel: string, listener: (...args: any[]) => void) => state.listeners.add(listener),
  removeListener: (_channel: string, listener: (...args: any[]) => void) => state.listeners.delete(listener)
} }))
import { onBrowserTabShortcut } from "../../src/preload/browser-tab-shortcuts"

it("validates directions, coalesces tab-switch handoffs and disables after the final controller leaves", async () => {
  const callback = vi.fn()
  const off = onBrowserTabShortcut(callback)
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("browser:tab-shortcuts-enabled", true)
  for (const direction of [1, -1, 0, "1", null, {}, undefined]) state.listeners.forEach(listener => listener({}, direction))
  expect(callback.mock.calls).toEqual([[1], [-1]])
  const second = onBrowserTabShortcut(vi.fn())
  off(); off()
  second()
  const next = onBrowserTabShortcut(callback)
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("browser:tab-shortcuts-enabled", true)
  expect(state.send).not.toHaveBeenCalledWith("browser:tab-shortcuts-enabled", false)
  next()
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("browser:tab-shortcuts-enabled", false)
  expect(state.listeners.size).toBe(0)
})
