import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createPageAccentScript, pageAccentScript } from "@/pages/browser/page-accent"

beforeEach(() => {
  const context = {
    fillStyle: "transparent",
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    getImageData() {
      const hex = /^#([0-9a-f]{6})$/i.exec(this.fillStyle)?.[1]
      const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(this.fillStyle)
      const channels = hex ? hex.match(/../g)?.map(channel => parseInt(channel, 16)) : rgb?.slice(1).map(Number)
      return { data: channels ? [...channels, 255] : [0, 0, 0, 0] }
    }
  }
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D)
})

afterEach(() => {
  document.head.innerHTML = ""
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
})

it("selects the first matching chromatic theme-color and skips neutral declarations", () => {
  document.head.innerHTML = `
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ff00aa">
    <meta name="theme-color" content="#202124">
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#439bf4">`
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: media.includes("dark") }))
  expect(window.eval(pageAccentScript)).toBe("#439bf4")
})

it("reads the visible navigation logo's computed SVG paint and ignores article logos", () => {
  document.head.innerHTML = `<style>.logo__letter { fill: #a4cbfa } .logo__text { fill: #ffffff }</style>`
  document.body.innerHTML = `
    <article><svg class="logo"><path style="fill: #ff0000"></path></svg></article>
    <nav><a class="logo" href="/zh-CN/"><svg><path class="logo__text"></path><path class="logo__letter"></path></svg></a></nav>`
  const logo = document.querySelector("nav svg")!
  expect(window.eval(pageAccentScript)).toBeUndefined()
  vi.spyOn(logo, "getClientRects").mockReturnValue([new DOMRect(0, 0, 110, 28)] as unknown as DOMRectList)
  expect(window.eval(pageAccentScript)).toBe("#a4cbfa")
})

it("in dark mode skips dark page paints and accepts a subsequent white logo", () => {
  document.head.innerHTML = '<meta name="theme-color" content="#24292f"><meta name="theme-color" content="#ffffff">'
  expect(window.eval(createPageAccentScript(true))).toBe("#ffffff")
  document.head.innerHTML = '<meta name="theme-color" content="#40464d"><meta name="theme-color" content="#4285f4">'
  expect(window.eval(createPageAccentScript(true))).toBe("#4285f4")
})
