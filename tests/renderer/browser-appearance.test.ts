import { expect, it, vi } from "vitest"
vi.mock("@resources/vendor/darkreader/darkreader.js?raw", () => ({ default: "window.installs = (window.installs || 0) + 1; exports.setFetchMethod = () => {}; exports.enable = (options) => { window.palette = options; window.enabled = true; }; exports.disable = () => { window.enabled = false; };" }))
import { guestAppearanceScript } from "@/pages/browser/guest-appearance"
it("switches a loaded page dark, light, and dark again without reinstalling or touching site globals", () => {
  const page: any = { fetch: vi.fn(), DarkReader: { siteOwned: true } }
  const apply = (dark: boolean) => new Function("window", guestAppearanceScript(dark))(page)
  apply(false)
  apply(true)
  expect(document.documentElement.dataset.vesselGuestTheme).toBe("dark")
  expect(page.enabled).toBe(true)
  expect(page.palette.darkSchemeBackgroundColor).toBe("#22272E")
  apply(false)
  expect(document.documentElement.dataset.vesselGuestTheme).toBe("light")
  expect(page.enabled).toBe(false)
  apply(true)
  expect(page.enabled).toBe(true)
  expect(page.installs).toBe(1)
  expect(page.DarkReader).toEqual({ siteOwned: true })
})

it("reveals subsequent theme changes and reuses the installed runtime", async () => {
  const page: any = { fetch: vi.fn() }
  document.documentElement.dataset.vesselGuestTheme = "light"
  const start = vi.fn((update: () => Promise<void>) => { const done = update(); return { ready: done, finished: done } })
  Object.defineProperty(document, "startViewTransition", { configurable: true, value: start })
  const media = vi.fn(() => ({ matches: false }))
  const apply = (dark: boolean, include: boolean) => new Function("window", "matchMedia", `return ${guestAppearanceScript(dark, true, include)}`)(page, media)
  try {
    await apply(true, true)
    expect(start).toHaveBeenCalledOnce()
    expect(page.installs).toBe(1)
    const style = document.getElementById("vessel-guest-theme-transition")!
    expect(style.textContent).toContain("clip-path:inset(0 0 100% 0)")
    expect(document.documentElement.dataset.vesselThemeAnimating).toBeUndefined()
    await apply(false, false)
    await apply(true, false)
    expect(page.installs).toBe(1)
    expect(start).toHaveBeenCalledTimes(3)
    expect(guestAppearanceScript(true, true, false)).not.toContain("window.installs")
  } finally {
    delete document.documentElement.dataset.vesselGuestTheme
    document.getElementById("vessel-guest-theme-transition")?.remove()
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: undefined })
  }
})
