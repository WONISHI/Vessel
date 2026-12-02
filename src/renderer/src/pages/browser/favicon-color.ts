import { FastAverageColor } from "fast-average-color"
import type { CSSProperties } from "react"
import { SITE_ACCENT_FOREGROUND } from "../../../../shared/browser-accent"

export const DEFAULT_SITE_COLOR = "#16a34a"
const extractor = new FastAverageColor()

export function effectiveSiteColor(color?: string): string {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_SITE_COLOR
}

export function siteAccentStyle(color?: string): CSSProperties {
  const background = effectiveSiteColor(color)
  return { "--browser-site-color": background, "--browser-site-foreground": SITE_ACCENT_FOREGROUND } as CSSProperties
}

/** Rank the remaining colors by pixel count after applying the appearance filter. */
export function faviconPixelColor(pixels: Uint8ClampedArray, dark: boolean) {
  let monochrome = true
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2]
    const brightest = Math.max(r, g, b)
    const neutral = brightest - Math.min(r, g, b) <= 24
    const black = brightest <= 40
    // Charcoal logos (for example #24292f) are still near-black on dark surfaces.
    const darkColor = brightest <= 80
    if (pixels[offset + 3] < 64 || (dark ? darkColor : neutral && !black)) {
      pixels[offset + 3] = 0
    } else if (!neutral) {
      monochrome = false
    }
  }
  const [r, g, b, alpha] = extractor.getColorFromArray4(pixels, { algorithm: "dominant", ignoredColor: [[0, 0, 0, 0]] })
  if (!alpha) return undefined
  return { color: `#${[r, g, b].map(channel => channel.toString(16).padStart(2, "0")).join("")}`, monochrome }
}

export async function faviconColor(source: string | undefined, dark: boolean) {
  if (!source) return undefined
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    const scale = Math.min(1, 100 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) return undefined
    context.imageSmoothingEnabled = false
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return faviconPixelColor(context.getImageData(0, 0, canvas.width, canvas.height).data, dark)
  } catch { return undefined }
}
