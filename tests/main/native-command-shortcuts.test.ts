import { EventEmitter } from "node:events"
import { expect, it, vi } from "vitest"
import { registerCommandShortcuts } from "@main/command-shortcuts"

function createHost() {
  const host = Object.assign(new EventEmitter(), { send: vi.fn(), focus: vi.fn(), isDestroyed: () => false })
  registerCommandShortcuts(host as any)
  const guest = new EventEmitter()
  host.emit("did-attach-webview", {}, guest)
  const enable = (value: boolean) => host.emit("ipc-message", {}, "app:command-shortcuts-enabled", value)
  return { host, guest, enable }
}

it("forwards host/child-frame and guest commands once and gives the palette keyboard focus", () => {
  const { host, guest, enable } = createHost()
  enable(true)
  for (const source of [host, guest]) {
    const preventDefault = vi.fn()
    source.emit("before-input-event", { preventDefault }, { type: "keyDown", key: "p", meta: true })
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(host.focus).toHaveBeenCalled()
    expect(host.send).toHaveBeenLastCalledWith("app:command", "command")
  }
  expect(host.send).toHaveBeenCalledTimes(2)
  expect(host.focus.mock.invocationCallOrder[0]).toBeLessThan(host.send.mock.invocationCallOrder[0])
  guest.emit("before-input-event", { preventDefault: vi.fn() }, { type: "keyDown", key: "p", meta: true, isAutoRepeat: true })
  expect(host.send).toHaveBeenCalledTimes(2)
  expect(host.focus).toHaveBeenCalledTimes(2)
})

it("does not consume shortcuts in standalone windows without a command controller", () => {
  const { host, guest, enable } = createHost()
  const preventDefault = vi.fn()
  const input = { type: "keyDown", key: "b", control: true, shift: true }
  guest.emit("before-input-event", { preventDefault }, input)
  enable(true)
  guest.emit("before-input-event", { preventDefault }, input)
  expect(host.send).toHaveBeenLastCalledWith("app:command", "openBrowser")
  enable(false)
  host.emit("before-input-event", { preventDefault }, input)
  expect(preventDefault).toHaveBeenCalledOnce()
})

it("preserves editor/page keys, key releases, IME and unrelated modifiers", () => {
  const { host, guest, enable } = createHost()
  enable(true)
  const preventDefault = vi.fn()
  for (const change of [{ key: "k" }, { key: "f" }, { key: "s" }, { type: "keyUp" }, { isComposing: true }, { alt: true }, { meta: false }]) {
    guest.emit("before-input-event", { preventDefault }, { type: "keyDown", key: "p", meta: true, ...change })
  }
  expect(preventDefault).not.toHaveBeenCalled()
  expect(host.send).not.toHaveBeenCalled()
})

it("does not move typing focus for appearance and window-control commands", () => {
  const { host, guest, enable } = createHost()
  enable(true)
  for (const key of ["j", "y", "u"]) {
    guest.emit("before-input-event", { preventDefault: vi.fn() }, { type: "keyDown", key, control: true, shift: true })
  }
  expect(host.send.mock.calls.map(call => call[1])).toEqual(["toggleTheme", "showControls", "hideControls"])
  expect(host.focus).not.toHaveBeenCalled()
})

it("resets readiness only when the host document is replaced, and ignores a destroyed host", () => {
  const { host, enable } = createHost()
  enable(true)
  const preventDefault = vi.fn()
  const press = () => host.emit("before-input-event", { preventDefault }, { type: "keyDown", key: "p", control: true })
  host.emit("did-start-navigation", {}, "", false, false)
  press()
  host.emit("did-start-navigation", {}, "", true, true)
  press()
  host.emit("did-start-navigation", {}, "", false, true)
  press()
  expect(host.send).toHaveBeenCalledTimes(2)
  enable(true)
  host.isDestroyed = () => true
  press()
  expect(host.send).toHaveBeenCalledTimes(2)
})
