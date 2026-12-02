/** Read colors from the loaded page without fetching assets or sampling its content. */
export function readPageAccent(dark = false): string | undefined {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) return

  const chromaticColor = (value: string) => {
    // Use a transparent starting value so an invalid fill (such as SVG `none`)
    // cannot accidentally reuse the previous color.
    context.fillStyle = "transparent"
    context.fillStyle = value
    context.clearRect(0, 0, 1, 1)
    context.fillRect(0, 0, 1, 1)
    const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data
    const brightest = Math.max(r, g, b)
    if (alpha < 128 || (dark ? brightest <= 80 : brightest - Math.min(r, g, b) <= 24)) return
    return `#${[r, g, b].map(channel => channel.toString(16).padStart(2, "0")).join("")}`
  }

  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color" i][content]')) {
    const media = meta.getAttribute("media")
    if (media && !matchMedia(media).matches) continue
    const color = chromaticColor(meta.content)
    if (color) return color
  }

  // Scope the fallback to branding in the site header, away from page content and ads.
  const brand = '.logo, [class*="site-logo" i], [class*="brand-logo" i], [aria-label*="logo" i]'
  const headerIcons = document.querySelectorAll('header svg, nav svg, [role="banner"] svg')
  const logos = Array.from(headerIcons).filter(icon => icon.closest(brand)).slice(0, 8)
  for (const logo of logos) {
    if (!logo.getClientRects().length || getComputedStyle(logo).visibility === "hidden") continue
    for (const shape of Array.from(logo.querySelectorAll('path, circle, rect, line, polygon, polyline, ellipse, use')).slice(0, 64)) {
      const style = getComputedStyle(shape)
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue
      const color = (style.fillOpacity !== "0" && chromaticColor(style.fill)) || (style.strokeOpacity !== "0" && chromaticColor(style.stroke))
      if (color) return color
    }
  }
  return undefined
}

export const pageAccentScript = `(${readPageAccent.toString()})()`

export const createPageAccentScript = (dark: boolean) => dark ? `(${readPageAccent.toString()})(true)` : pageAccentScript
