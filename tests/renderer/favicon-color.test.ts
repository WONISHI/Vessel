import { expect, it, vi } from "vitest"
import { DEFAULT_SITE_COLOR, effectiveSiteColor, faviconColor, faviconPixelColor, siteAccentStyle } from "@/pages/browser/favicon-color"

function pixels(...groups: [hex: string, count: number, alpha?: number][]) {
  return new Uint8ClampedArray(groups.flatMap(([hex, count, alpha = 255]) => {
    const rgba = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16)).concat(alpha)
    return Array.from({ length: count }, () => rgba).flat()
  }))
}

it("in light mode skips white and gray and chooses the most frequent remaining color", () => {
  const image = pixels(["#f8f9fa", 50], ["#808080", 30], ["#4285f4", 10], ["#fc6d26", 5])
  expect(faviconPixelColor(image, false)).toEqual({ color: "#4285f4", monochrome: false })
})

it("in light mode takes black if it ranks ahead of the other remaining colors", () => {
  const image = pixels(["#ffffff", 50], ["#15141a", 30], ["#4285f4", 10])
  expect(faviconPixelColor(image, false)).toEqual({ color: "#15141a", monochrome: false })
})

it("in dark mode skips near-black pixels and keeps white and gray in the ranking", () => {
  expect(faviconPixelColor(pixels(["#15141a", 50], ["#ffffff", 20], ["#4285f4", 10]), true)).toEqual({ color: "#ffffff", monochrome: false })
  expect(faviconPixelColor(pixels(["#080808", 50], ["#808080", 20]), true)).toEqual({ color: "#808080", monochrome: true })
  expect(faviconPixelColor(pixels(["#000000", 50], ["#fc6d26", 10]), true)).toEqual({ color: "#fc6d26", monochrome: false })
})

it("returns no sample when all colors are filtered or transparent", () => {
  expect(faviconPixelColor(pixels(["#ffffff", 50], ["#a0a0a0", 25]), false)).toBeUndefined()
  expect(faviconPixelColor(pixels(["#15141a", 50], ["#4285f4", 50, 0]), true)).toBeUndefined()
})

it("decodes icons before sampling their pixels and handles decode failures", async () => {
  const decode = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("decode failed"))
  vi.stubGlobal("Image", class { decode = decode; naturalWidth = 32; naturalHeight = 32 })
  const drawImage = vi.fn()
  const context = { drawImage, getImageData: () => ({ data: pixels(["#ffffff", 15], ["#4792f1", 5]) }) }
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D)
  try {
    expect(await faviconColor(undefined, false)).toBeUndefined()
    expect(await faviconColor("data:image/png;base64,icon", false)).toEqual({ color: "#4792f1", monochrome: false })
    expect(drawImage).toHaveBeenCalledOnce()
    expect(await faviconColor("data:image/png;base64,broken", true)).toBeUndefined()
  } finally { vi.unstubAllGlobals() }
})

it("uses white text and icons on the selected accent background for every site color", () => {
  for (const color of ["#ffffff", "#15141a", "#a4cbfa", "#4792f1", "#16a34a"]) {
    expect(siteAccentStyle(color)).toMatchObject({ "--browser-site-color": color, "--browser-site-foreground": "#fff" })
  }
  expect(effectiveSiteColor("invalid")).toBe(DEFAULT_SITE_COLOR)
})

it("filters charcoal dominant colors in dark mode before ranking white or colored alternatives", () => {
  expect(faviconPixelColor(pixels(["#24292f", 100], ["#ffffff", 30], ["#4285f4", 10]), true)?.color).toBe("#ffffff")
  expect(faviconPixelColor(pixels(["#40464d", 100], ["#fc6d26", 20]), true)?.color).toBe("#fc6d26")
  expect(faviconPixelColor(pixels(["#24292f", 100]), true)).toBeUndefined()
})
