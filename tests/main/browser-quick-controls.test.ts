import { EventEmitter } from "node:events"
import { expect, it, vi } from "vitest"
import { registerBrowserQuickControls } from "@main/browser/browser-quick-controls"

it("captures Ctrl Space from the host and a guest before DOM-ready, once per press and only while enabled", () => {
  const handlers = new Map<string, (...args: any[]) => void>()
  const host = Object.assign(new EventEmitter(), {
    ipc: { handle: (name: string, handler: (...args: any[]) => void) => handlers.set(name, handler) },
    focus: vi.fn(), send: vi.fn(), isDestroyed: () => false
  })
  registerBrowserQuickControls(host as any)
  const guest = new EventEmitter()
  host.emit("did-attach-webview", {}, guest)
  const enabled = handlers.get("browser:quick-controls-enabled")!
  const preventDefault = vi.fn()
  const key = { type: "keyDown", key: " ", code: "Space", control: true }
  guest.emit("before-input-event", { preventDefault }, key)
  expect(preventDefault).not.toHaveBeenCalled()
  enabled({}, true)
  guest.emit("before-input-event", { preventDefault }, key)
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(host.focus).toHaveBeenCalledOnce()
  expect(host.send).toHaveBeenCalledExactlyOnceWith("browser:quick-controls")
  host.emit("before-input-event", { preventDefault }, key)
  expect(host.send).toHaveBeenCalledTimes(2)
  guest.emit("before-input-event", { preventDefault }, { ...key, isAutoRepeat: true })
  guest.emit("before-input-event", { preventDefault }, { ...key, type: "keyUp" })
  guest.emit("before-input-event", { preventDefault }, { ...key, shift: true })
  guest.emit("before-input-event", { preventDefault }, { ...key, control: false, meta: true })
  expect(host.send).toHaveBeenCalledTimes(2)
  enabled({}, false)
  guest.emit("before-input-event", { preventDefault }, key)
  expect(host.send).toHaveBeenCalledTimes(2)
  enabled({}, true)
  host.emit("did-start-navigation", {}, "https://host.test/", false, true)
  guest.emit("before-input-event", { preventDefault }, key)
  expect(host.send).toHaveBeenCalledTimes(2)
})
