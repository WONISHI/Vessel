import { EventEmitter } from "node:events"
import { expect, it, vi } from "vitest"
import { registerPageFullscreenShortcut } from "@main/page-fullscreen-shortcut"

it("forwards Ctrl F11 from host frames and guests once per press without changing focus", () => {
  let destroyed = false
  const host = Object.assign(new EventEmitter(), { send: vi.fn(), focus: vi.fn(), isDestroyed: () => destroyed })
  registerPageFullscreenShortcut(host as any)
  const guest = new EventEmitter()
  host.emit("did-attach-webview", {}, guest)
  const preventDefault = vi.fn()
  const key = { type: "keyDown", key: "F11", code: "F11", control: true }
  guest.emit("before-input-event", { preventDefault }, key)
  expect(preventDefault).not.toHaveBeenCalled()
  host.emit("ipc-message", {}, "app:page-fullscreen-shortcut-enabled", true)
  for (const source of [host, guest]) source.emit("before-input-event", { preventDefault }, key)
  expect(host.send.mock.calls).toEqual([["app:toggle-page-fullscreen"], ["app:toggle-page-fullscreen"]])
  guest.emit("before-input-event", { preventDefault }, { ...key, isAutoRepeat: true })
  expect(preventDefault).toHaveBeenCalledTimes(3)
  expect(host.send).toHaveBeenCalledTimes(2)
  for (const change of [{ control: false }, { meta: true }, { alt: true }, { shift: true }, { type: "keyUp" }]) {
    guest.emit("before-input-event", { preventDefault }, { ...key, ...change })
  }
  expect(preventDefault).toHaveBeenCalledTimes(3)
  expect(host.focus).not.toHaveBeenCalled()
  host.emit("ipc-message", {}, "app:page-fullscreen-shortcut-enabled", false)
  guest.emit("before-input-event", { preventDefault }, key)
  expect(preventDefault).toHaveBeenCalledTimes(3)
  host.emit("ipc-message", {}, "app:page-fullscreen-shortcut-enabled", true)
  destroyed = true
  host.emit("before-input-event", { preventDefault }, key)
  expect(host.send).toHaveBeenCalledTimes(2)
})
