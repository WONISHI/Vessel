import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { WebviewTag } from "electron"
import { useBrowserErrorAlerts } from "@/pages/browser/use-browser-error-alerts"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it("defaults to no listener, enables persisted opt-in and clears alerts when disabled", async () => {
  let enabled: boolean | undefined
  const getSettings = vi.fn(async () => ({ browserErrorAlertsEnabled: enabled }))
  vi.stubGlobal("electronAPI", { getSettings })
  const view = document.createElement("webview") as unknown as WebviewTag
  view.src = "http://localhost:9523/login"
  const add = vi.spyOn(view, "addEventListener"), remove = vi.spyOn(view, "removeEventListener")
  const update = vi.fn()
  const ref = { current: view }, updates = { current: update }
  const emit = () => view.dispatchEvent(Object.assign(new Event("console-message"), { message: "Uncaught TypeError: invalid value", level: 3 }))
  const hook = renderHook(() => useBrowserErrorAlerts(ref, "tab", updates))
  await act(async () => {})
  expect(add).not.toHaveBeenCalled()
  emit()
  expect(update).not.toHaveBeenCalledWith("tab", expect.objectContaining({ devError: expect.any(String) }))
  enabled = true
  await act(async () => { window.dispatchEvent(new Event("vessel:settings-saved")) })
  emit()
  expect(update).toHaveBeenLastCalledWith("tab", { devError: "Uncaught TypeError: invalid value" })
  enabled = false
  await act(async () => { window.dispatchEvent(new Event("vessel:settings-saved")) })
  update.mockClear()
  emit()
  expect(update).not.toHaveBeenCalled()
  expect(remove).toHaveBeenCalledWith("console-message", expect.any(Function))
  hook.unmount()
})
