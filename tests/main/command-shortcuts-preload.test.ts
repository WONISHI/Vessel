import { expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({ send: vi.fn(), listeners: new Set<(...args: any[]) => void>() }))
vi.mock("electron", () => ({ ipcRenderer: {
  send: state.send,
  on: (_channel: string, listener: (...args: any[]) => void) => state.listeners.add(listener),
  removeListener: (_channel: string, listener: (...args: any[]) => void) => state.listeners.delete(listener)
} }))
import { onCommandPalette } from "../../src/preload/command-shortcuts"

it("coalesces controller effect handoffs and disables native routing after the last unsubscribe", async () => {
  const callback = vi.fn()
  const off = onCommandPalette(callback)
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("app:command-shortcuts-enabled", true)
  state.listeners.forEach(listener => listener({}, "openWorkspace"))
  expect(callback).toHaveBeenCalledWith("openWorkspace")
  off(); off()
  const offNext = onCommandPalette(callback)
  await Promise.resolve()
  expect(state.send.mock.calls).toEqual([
    ["app:command-shortcuts-enabled", true], ["app:command-shortcuts-enabled", true]
  ])
  offNext()
  await Promise.resolve()
  expect(state.send).toHaveBeenLastCalledWith("app:command-shortcuts-enabled", false)
  expect(state.listeners.size).toBe(0)
})
