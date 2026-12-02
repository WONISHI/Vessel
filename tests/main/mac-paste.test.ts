import { afterEach, expect, it, vi } from "vitest"
import { performMacPaste } from "@main/clipboard/mac-paste"
afterEach(() => vi.useRealTimers())
it("restores focus asynchronously and sends paste from the in-process native component", async () => {
  vi.useFakeTimers()
  const api = { activate: vi.fn(), frontmostPid: vi.fn().mockReturnValue(42), paste: vi.fn() }
  const work = performMacPaste(42, api)
  expect(api.activate).toHaveBeenCalledWith(42)
  expect(api.paste).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(105)
  await work
  expect(api.paste).toHaveBeenCalledExactlyOnceWith(42)
})
it("does not send keys if focus changes while restoring the original application", async () => {
  vi.useFakeTimers()
  const api = { activate: vi.fn(), frontmostPid: vi.fn().mockReturnValueOnce(42).mockReturnValue(7), paste: vi.fn() }
  const work = performMacPaste(42, api).catch(error => error.message)
  await vi.advanceTimersByTimeAsync(105)
  expect(await work).toContain("输入焦点已改变")
  expect(api.paste).not.toHaveBeenCalled()
})
