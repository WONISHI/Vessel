import { EventEmitter } from "node:events"
import { expect, it, vi } from "vitest"
import { matchesShortcut, shortcutLabel } from "@vessel/utils"
import { registerBrowserTabShortcuts } from "@main/browser/browser-tab-shortcuts"

function setup() {
  const host = Object.assign(new EventEmitter(), { send: vi.fn(), focus: vi.fn(), isDestroyed: () => false })
  registerBrowserTabShortcuts(host as any)
  const guest = Object.assign(new EventEmitter(), { devToolsWebContents: undefined as any })
  host.emit("did-attach-webview", {}, guest)
  const enable = (value: boolean) => host.emit("ipc-message", {}, "browser:tab-shortcuts-enabled", value)
  const preventDefault = vi.fn()
  const press = (source: EventEmitter, options = {}) => source.emit("before-input-event", { preventDefault }, { type: "keyDown", key: "ArrowRight", control: true, ...options })
  return { host, guest, enable, preventDefault, press }
}

it("uses the same Ctrl/Command arrows and readable labels in settings and native input", () => {
  expect(matchesShortcut({ key: "ArrowLeft", control: true }, "browserPreviousTab")).toBe(true)
  expect(matchesShortcut({ key: "ArrowRight", metaKey: true }, "browserNextTab")).toBe(true)
  expect(shortcutLabel("browserPreviousTab", true)).toBe("⌘ + ←")
  expect(shortcutLabel("browserNextTab", false)).toBe("Ctrl + →")
})

it("forwards host, guest/child-frame and DevTools shortcuts once per press", () => {
  const { host, guest, enable, preventDefault, press } = setup()
  press(guest)
  expect(preventDefault).not.toHaveBeenCalled()
  enable(true)
  const tools = Object.assign(new EventEmitter(), { isDestroyed: () => false })
  guest.devToolsWebContents = tools
  guest.emit("devtools-opened")
  guest.emit("devtools-opened")
  for (const source of [host, guest, tools]) {
    press(source)
    press(source, { key: "ArrowLeft", control: false, meta: true })
  }
  expect(host.send.mock.calls).toEqual(Array.from({ length: 3 }, () => [["browser:switch-adjacent-tab", 1], ["browser:switch-adjacent-tab", -1]]).flat())
  expect(host.focus).toHaveBeenCalledTimes(6)
  expect(preventDefault).toHaveBeenCalledTimes(6)
  press(guest, { isAutoRepeat: true })
  expect(preventDefault).toHaveBeenCalledTimes(7)
  expect(host.send).toHaveBeenCalledTimes(6)
  expect(host.focus).toHaveBeenCalledTimes(6)
})

it("preserves unrelated arrows/modifiers, key releases and IME input", () => {
  const { host, guest, enable, press, preventDefault } = setup()
  enable(true)
  for (const options of [{ control: false }, { alt: true }, { shift: true }, { isComposing: true }, { key: "ArrowUp" }, { type: "keyUp" }]) press(guest, options)
  expect(preventDefault).not.toHaveBeenCalled()
  expect(host.send).not.toHaveBeenCalled()
})

it("disables forwarding with the browser controller or a new host document", () => {
  const { host, guest, enable, press } = setup()
  enable(true)
  host.emit("did-start-navigation", {}, "", false, false)
  press(guest)
  host.emit("did-start-navigation", {}, "", true, true)
  press(guest)
  host.emit("did-start-navigation", {}, "", false, true)
  press(guest)
  expect(host.send).toHaveBeenCalledTimes(2)
  enable(true)
  enable(false)
  press(host)
  enable(true)
  host.isDestroyed = () => true
  press(guest)
  expect(host.send).toHaveBeenCalledTimes(2)
})
