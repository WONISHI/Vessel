import { EventEmitter } from "node:events"
import { afterEach, expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({ focused: null as any }))
vi.mock("electron", () => ({
  webContents: { getFocusedWebContents: () => state.focused },
  BrowserWindow: { fromWebContents: (contents: any) => contents.owner }
}))
import { registerWindowKeyboardFocus } from "@main/window-keyboard-focus"

afterEach(() => { state.focused = null; vi.useRealTimers() })
function createWindow() {
  vi.useFakeTimers()
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, isFocused: () => true, isVisible: () => true,
    isMinimized: () => false, isEnabled: () => true,
    webContents: { isDestroyed: () => false, focus: vi.fn() }
  })
  registerWindowKeyboardFocus(window as any)
  return window
}

it("restores keyboard input on native activation without requiring a click", () => {
  const window = createWindow()
  window.emit("focus")
  expect(window.webContents.focus).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(window.webContents.focus).toHaveBeenCalledOnce()
})

it.each(["host", "guest", "devtools"])("preserves an already focused %s and its selection", kind => {
  const window = createWindow()
  state.focused = kind === "host" ? Object.assign(window.webContents, { isFocused: () => true }) : {
    owner: kind === "devtools" ? window : undefined,
    hostWebContents: kind === "guest" ? window.webContents : undefined,
    isDestroyed: () => false, isFocused: () => true
  }
  window.emit("focus")
  vi.runAllTimers()
  expect(window.webContents.focus).not.toHaveBeenCalled()
})

it("lets Chromium restore a guest before checking the keyboard destination", () => {
  const window = createWindow()
  window.emit("focus")
  state.focused = { owner: window, isDestroyed: () => false, isFocused: () => true }
  vi.runAllTimers()
  expect(window.webContents.focus).not.toHaveBeenCalled()
})

it("recognizes nested guests even when they have no direct BrowserWindow owner", () => {
  const window = createWindow()
  state.focused = { hostWebContents: { hostWebContents: window.webContents, isDestroyed: () => false }, isDestroyed: () => false, isFocused: () => true }
  window.emit("focus")
  vi.runAllTimers()
  expect(window.webContents.focus).not.toHaveBeenCalled()
})

it("repairs a stale keyboard destination belonging to a different window", () => {
  const window = createWindow()
  state.focused = { owner: {}, isDestroyed: () => false, isFocused: () => true }
  window.emit("focus")
  vi.runAllTimers()
  expect(window.webContents.focus).toHaveBeenCalledOnce()
})

it.each(["isDestroyed", "isMinimized", "isFocused", "isVisible", "isEnabled"] as const)("does not focus unavailable windows (%s)", property => {
  const window = createWindow()
  window[property] = () => property === "isDestroyed" || property === "isMinimized"
  window.emit("focus")
  vi.runAllTimers()
  expect(window.webContents.focus).not.toHaveBeenCalled()
})

it.each(["blur", "closed"])("cancels restoration on %s", event => {
  const window = createWindow()
  window.emit("focus")
  window.emit(event)
  vi.runAllTimers()
  expect(window.webContents.focus).not.toHaveBeenCalled()
  if (event === "closed") expect(window.listenerCount("focus")).toBe(0)
})
