import { act, cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { Guest } from "@/pages/browser/components/guest"
import { newTab } from "@/pages/browser/components/index-shared"
import { effectiveSiteColor } from "@/pages/browser/favicon-color"
import { pageAccentScript } from "@/pages/browser/page-accent"
const mock = vi.hoisted(() => ({ color: vi.fn(), dark: false }))
vi.mock("@/pages/browser/favicon-color", async importOriginal => ({ ...await importOriginal<typeof import("@/pages/browser/favicon-color")>(), faviconColor: mock.color }))
vi.mock("@/hooks/use-dark-appearance", () => ({ useDarkAppearance: () => mock.dark }))
vi.mock("@/pages/browser/guest-appearance", () => ({ guestAppearanceScript: () => "" }))
afterEach(() => { cleanup(); mock.dark = false })

it("synchronizes the menu and guest color, ignores an old icon result and restores green on failure", async () => {
  let resolveOld!: (data: string) => void
  const fetch = vi.fn().mockImplementationOnce(() => new Promise<string>(resolve => { resolveOld = resolve }))
    .mockResolvedValueOnce("new-icon").mockRejectedValueOnce(new Error("offline"))
  mock.color.mockImplementation(async (data: string) => data ? { color: data === "new-icon" ? "#4792f1" : "#ff0000", monochrome: false } : undefined)
  window.electronAPI = { browserFaviconData: fetch } as any
  const update = vi.fn(), register = vi.fn(), send = vi.fn()
  const tab = { ...newTab(), url: "https://example.com", favicon: "https://example.com/old.png" }
  const result = render(<Guest tab={tab} visible register={register} update={update} />)
  const view = result.container.querySelector("webview")!
  Object.assign(view, { send, getWebContentsId: () => 7, executeJavaScript: vi.fn().mockResolvedValue(undefined), getURL: () => tab.url, getTitle: () => "Example", canGoBack: () => false, canGoForward: () => false })
  act(() => { view.dispatchEvent(new Event("dom-ready")) })
  expect(send).toHaveBeenCalledWith("vessel:site-color", "#16a34a")
  result.rerender(<Guest tab={{ ...tab, favicon: "https://example.com/new.png" }} visible register={register} update={update} />)
  await waitFor(() => expect(update).toHaveBeenCalledWith(tab.id, { faviconColor: "#4792f1" }))
  await act(async () => { resolveOld("old-icon") })
  expect(send).not.toHaveBeenCalledWith("vessel:site-color", "#ff0000")
  result.rerender(<Guest tab={{ ...tab, favicon: "https://example.com/broken.png" }} visible register={register} update={update} />)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
  expect(send).toHaveBeenLastCalledWith("vessel:site-color", "#16a34a")
  expect(update).toHaveBeenLastCalledWith(tab.id, { faviconColor: "#16a34a" })
  fetch.mockResolvedValueOnce("new-icon")
  act(() => { window.dispatchEvent(new CustomEvent("vessel-favicon-loaded", { detail: "https://example.com/broken.png" })) })
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4))
  await waitFor(() => expect(send).toHaveBeenLastCalledWith("vessel:site-color", "#4792f1"))
  // A later request for the same visible icon may fail or decode as empty.
  // Neither the refresh's pending state nor its fallback may erase the good color.
  for (const empty of [false, true]) {
    send.mockClear()
    update.mockClear()
    if (empty) fetch.mockResolvedValueOnce(undefined)
    else fetch.mockRejectedValueOnce(new Error("temporary network failure"))
    await act(async () => {
      window.dispatchEvent(new CustomEvent("vessel-favicon-loaded", { detail: "https://example.com/broken.png" }))
    })
    expect(send).toHaveBeenLastCalledWith("vessel:site-color", "#4792f1")
    expect(send).not.toHaveBeenCalledWith("vessel:site-color", "#16a34a")
    expect(update).not.toHaveBeenCalledWith(tab.id, { faviconColor: "#16a34a" })
  }

})

it("uses the page branding color when the favicon has no usable pixels", async () => {
  const url = "https://developer.mozilla.org/zh-CN/"
  const blueLogo = "#a4cbfa"
  const menuColor = effectiveSiteColor(blueLogo)
  mock.color.mockResolvedValue(undefined)
  const fetch = vi.fn().mockResolvedValue("black-and-white-icon")
  window.electronAPI = { browserFaviconData: fetch } as any
  const tab = { ...newTab(), url, favicon: new URL("/favicon.ico", url).href }
  const update = vi.fn(), send = vi.fn()
  const { container } = render(<Guest tab={tab} visible register={vi.fn()} update={update} />)
  const view = container.querySelector("webview")!
  const executeJavaScript = vi.fn(async script => script === pageAccentScript ? blueLogo : undefined)
  Object.assign(view, { send, executeJavaScript, getWebContentsId: () => 7, getURL: () => url, getTitle: () => "MDN Web Docs", canGoBack: () => false, canGoForward: () => false })
  act(() => view.dispatchEvent(new Event("dom-ready")))
  await waitFor(() => expect(update).toHaveBeenCalledWith(tab.id, { faviconColor: menuColor }))
  expect(fetch).toHaveBeenCalledWith(7, tab.favicon)
  expect(executeJavaScript).toHaveBeenCalledWith(pageAccentScript)
  expect(menuColor).not.toBe("#16a34a")
  expect(send).toHaveBeenLastCalledWith("vessel:site-color", menuColor)
})

it.each([
  { dark: false, color: "#15141a" },
  { dark: true, color: "#ffffff" }
])("keeps the filtered monochrome icon color in dark=$dark instead of replacing it with the page logo", async ({ dark, color }) => {
  mock.dark = dark
  mock.color.mockResolvedValue({ color, monochrome: true })
  window.electronAPI = { browserFaviconData: vi.fn().mockResolvedValue("monochrome-icon") } as any
  const tab = { ...newTab(), url: "https://developer.mozilla.org/zh-CN/", favicon: `https://developer.mozilla.org/favicon-${dark}.png` }
  const send = vi.fn(), update = vi.fn()
  const { container } = render(<Guest tab={tab} visible register={vi.fn()} update={update} />)
  const view = container.querySelector("webview")!
  const executeJavaScript = vi.fn(async script => script === pageAccentScript ? "#a4cbfa" : undefined)
  Object.assign(view, { send, executeJavaScript, getWebContentsId: () => 7, getURL: () => tab.url, getTitle: () => "MDN Web Docs", canGoBack: () => false, canGoForward: () => false })
  act(() => view.dispatchEvent(new Event("dom-ready")))
  await waitFor(() => expect(send).toHaveBeenLastCalledWith("vessel:site-color", color))
  expect(update).toHaveBeenCalledWith(tab.id, { faviconColor: color })
  expect(executeJavaScript).not.toHaveBeenCalledWith(pageAccentScript)
})

it("resamples the icon when appearance changes instead of reusing the other mode's color", async () => {
  const url = "https://appearance-accent.test"
  mock.color.mockImplementation(async (_data, dark) => ({ color: dark ? "#ffffff" : "#15141a", monochrome: true }))
  window.electronAPI = { browserFaviconData: vi.fn().mockResolvedValue("icon") } as any
  const tab = { ...newTab(), url, favicon: new URL("/favicon.ico", url).href }
  const update = vi.fn(), send = vi.fn(), register = vi.fn()
  const result = render(<Guest tab={tab} visible register={register} update={update} />)
  const view = result.container.querySelector("webview")!
  Object.assign(view, { send, executeJavaScript: vi.fn().mockResolvedValue(undefined), getWebContentsId: () => 7, getURL: () => url, getTitle: () => "Site", canGoBack: () => false, canGoForward: () => false })
  act(() => view.dispatchEvent(new Event("dom-ready")))
  await waitFor(() => expect(send).toHaveBeenLastCalledWith("vessel:site-color", "#15141a"))
  mock.dark = true
  result.rerender(<Guest tab={{ ...tab }} visible register={register} update={update} />)
  await waitFor(() => expect(send).toHaveBeenLastCalledWith("vessel:site-color", "#ffffff"))
})
