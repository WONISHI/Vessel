import { afterEach, expect, it, vi } from "vitest"
import type { editor } from "monaco-editor"
import { observeCodeEditorLayout } from "@/components/core/canvas/variants/code/editor-layout"

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it("keeps the same editor through bottom-panel resizes, minimap interaction and hidden workspace recovery", () => {
  vi.useFakeTimers()
  let notify!: () => void
  const disconnect = vi.fn()
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { notify = callback }
    observe = vi.fn()
    disconnect = disconnect
  })
  const container = document.createElement("div")
  let width = 1200, height = 800
  Object.defineProperties(container, { clientWidth: { get: () => width }, clientHeight: { get: () => height } })
  const layout = vi.fn()
  const subscription = observeCodeEditorLayout({ layout } as unknown as editor.IStandaloneCodeEditor, container)
  expect(layout).toHaveBeenLastCalledWith({ width: 1200, height: 800 })
  // The console animation may report several intermediate sizes in one frame.
  for (height of [760, 700, 600]) notify()
  vi.advanceTimersByTime(32)
  expect(layout).toHaveBeenCalledTimes(2)
  expect(layout).toHaveBeenLastCalledWith({ width: 1200, height: 600 })
  // Focus/minimap changes with identical dimensions must not invalidate the canvas.
  notify(); notify()
  vi.advanceTimersByTime(32)
  expect(layout).toHaveBeenCalledTimes(2)
  height = 0; notify()
  vi.advanceTimersByTime(32)
  expect(layout).toHaveBeenCalledTimes(2)
  width = 1000; height = 500; notify()
  vi.advanceTimersByTime(32)
  expect(layout).toHaveBeenLastCalledWith({ width: 1000, height: 500 })
  height = 800; notify()
  subscription.dispose()
  vi.advanceTimersByTime(32)
  expect(layout).toHaveBeenCalledTimes(3)
  expect(disconnect).toHaveBeenCalledOnce()
})
