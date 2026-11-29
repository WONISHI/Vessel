import { FastAverageColor } from "fast-average-color"

export const DEFAULT_SITE_COLOR = "#16a34a"
const extractor = new FastAverageColor()
// Exclude transparent pixels and the neutral axis (including near-white/black
// antialiasing), so a favicon's background cannot outvote its colored logo.
const ignoredColor = [
  [0, 0, 0, 0, 32] as [number, number, number, number, number],
  ...Array.from({ length: 17 }, (_, index) => {
    const gray = Math.min(index * 16, 255)
    return [gray, gray, gray, 255, 24] as [number, number, number, number, number]
  })
]

const luminance = (channels: number[]) => {
  const [r, g, b] = channels.map(value => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Validate cached/external values too, before they reach a menu background. Pale brand colors are darkened so white menu text stays readable. */
export function effectiveSiteColor(color?: string): string {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return DEFAULT_SITE_COLOR
  let channels = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16))
  if (Math.max(...channels) - Math.min(...channels) <= 24) return DEFAULT_SITE_COLOR
  for (let i = 0; i < 12 && luminance(channels) > 0.4; i++) channels = channels.map(value => Math.round(value * 0.88))
  return `#${channels.map(value => value.toString(16).padStart(2, "0")).join("")}`
}

/** Extract a chromatic logo color; neutral-only and unreadable icons retain green. */
export async function faviconColor(source?: string): Promise<string> {
  if (!source) return DEFAULT_SITE_COLOR
  try {
    const color = await extractor.getColorAsync(source, { algorithm: "dominant", ignoredColor, silent: true })
    return color.error || color.value[3] === 0 ? DEFAULT_SITE_COLOR : effectiveSiteColor(color.hex)
  } catch { return DEFAULT_SITE_COLOR }
}
