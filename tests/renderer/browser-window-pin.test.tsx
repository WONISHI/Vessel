import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { BrowserWindowPin } from "@/pages/browser/components/browser-window-pin"

const errorToast = vi.hoisted(() => vi.fn())
vi.mock("@/components/ui/sonner", () => ({ toast: { error: errorToast } }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("reads the native state, ignores repeat clicks while pending, and toggles pinning both ways", async () => {
  let resolveInitial!: (value: boolean) => void
  let resolveChange!: (value: boolean) => void
  const set = vi.fn(() => new Promise<boolean>(resolve => { resolveChange = resolve }))
  vi.stubGlobal("electronAPI", { getBrowserWindowPinned: () => new Promise<boolean>(resolve => { resolveInitial = resolve }), setBrowserWindowPinned: set })
  render(<BrowserWindowPin />)
  const button = screen.getByRole("button", { name: "窗口置顶" }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  await act(async () => resolveInitial(false))
  fireEvent.click(button)
  fireEvent.click(button)
  expect(set).toHaveBeenCalledExactlyOnceWith(true)
  expect(button.disabled).toBe(true)
  expect(button.getAttribute("aria-pressed")).toBe("false")
  await act(async () => resolveChange(true))
  expect(screen.getByRole("button", { name: "取消窗口置顶" }).getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(button)
  expect(set).toHaveBeenLastCalledWith(false)
  await act(async () => resolveChange(false))
  expect(button.getAttribute("aria-pressed")).toBe("false")
  expect(button.disabled).toBe(false)
})

it("preserves the native state on failure and reads an existing pin after renderer reload", async () => {
  const set = vi.fn().mockRejectedValue(new Error("native failure"))
  vi.stubGlobal("electronAPI", { getBrowserWindowPinned: vi.fn(async () => true), setBrowserWindowPinned: set })
  render(<BrowserWindowPin />)
  const button = await screen.findByRole("button", { name: "取消窗口置顶" }) as HTMLButtonElement
  fireEvent.click(button)
  await waitFor(() => expect(button.disabled).toBe(false))
  expect(set).toHaveBeenCalledWith(false)
  expect(button.getAttribute("aria-pressed")).toBe("true")
  expect(errorToast).toHaveBeenCalledWith("切换窗口置顶失败", { description: "native failure" })
})
