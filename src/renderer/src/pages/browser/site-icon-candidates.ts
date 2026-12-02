/** Read standard icons and tolerate sites that put a touch icon in a meta tag. */
export function declaredSiteIcons(root: ParentNode, base: string, matchesMedia?: (query: string) => boolean): string[] {
  const icons: string[] = [], touch: string[] = []
  for (const element of root.querySelectorAll('link[rel][href], meta[rel][href], meta[name="msapplication-TileImage" i][content]')) {
    const rel = (element.getAttribute("rel") ?? "").toLowerCase().split(/\s+/)
    const media = element.getAttribute("media")
    if (media && matchesMedia && !matchesMedia(media)) continue
    const touchIcon = element.hasAttribute("name") && !element.hasAttribute("rel") || rel.some(value => /^apple-touch-icon(?:-precomposed)?$/.test(value))
    const candidates = rel.includes("icon") ? icons : touchIcon ? touch : undefined
    const href = (element.getAttribute("href") ?? element.getAttribute("content"))?.trim()
    if (!candidates || !href || href.length >= 65536) continue
    if (/^data:image\//i.test(href)) { candidates.push(href); continue }
    try {
      const target = new URL(href, base)
      if (/^https?:$/.test(target.protocol) && !target.username && !target.password) candidates.push(target.href)
    } catch { /* Ignore malformed declarations. */ }
  }
  return [...new Set([...icons, ...touch])].slice(0, 8)
}

/** Return a branded header image or an inert, self-contained copy of its inline SVG. */
export function pageBrandIcon(): string | undefined {
  const sections = 'header, nav, [role="banner"]'
  const identity = '.logo, [class*="site-logo" i], [class*="brand-logo" i], .navbar-brand, [aria-label*="logo" i]'
  const shapes = new Set(['svg', 'g', 'path', 'circle', 'rect', 'line', 'ellipse', 'polygon', 'polyline', 'use', 'defs', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'stop'])
  const attributes = new Set('id viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy r rx ry width height d points transform fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits opacity gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity fx fy fr'.split(' '))
  const paint = ['color', 'fill', 'stroke', 'fill-opacity', 'stroke-opacity', 'opacity', 'stop-color', 'stop-opacity']
  const internalReference = /^#[\w.:-]+$/
  const safePaint = (value: string) => !/url\(/i.test(value) || /^url\(["']?#[\w.:-]+["']?\)$/i.test(value)

  const logos = document.querySelectorAll<HTMLImageElement | SVGSVGElement>('header img, header svg, nav img, nav svg, [role="banner"] img, [role="banner"] svg')
  for (const logo of Array.from(logos).slice(0, 100)) {
    const brand = logo.closest(identity)
    const link = logo.closest<HTMLAnchorElement>('a[href]')
    const home = link?.origin === location.origin && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/i.test(link.pathname)
    if ((!brand?.closest(sections) && !home) || !logo.getClientRects().length || getComputedStyle(logo).visibility === "hidden") continue
    if (logo instanceof HTMLImageElement) {
      const source = logo.currentSrc || logo.src
      if (source.length < 65536 && /^(https?:\/\/|data:image\/)/i.test(source)) return source
      continue
    }
    if (logo.querySelectorAll('*').length > 128) continue
    const copy = (node: Element): Element | undefined => {
      if (node.namespaceURI !== 'http://www.w3.org/2000/svg' || !shapes.has(node.localName)) return
      const result = document.createElementNS(node.namespaceURI, node.localName)
      for (const attr of node.attributes) {
        if (attributes.has(attr.name) && safePaint(attr.value)) result.setAttribute(attr.name, attr.value)
        if ((attr.name === 'href' || attr.name === 'xlink:href') && internalReference.test(attr.value)) result.setAttribute('href', attr.value)
      }
      const style = getComputedStyle(node)
      for (const name of paint) {
        if (/^currentcolor$/i.test(result.getAttribute(name) ?? '')) continue
        const value = style.getPropertyValue(name)
        if (value && safePaint(value)) result.setAttribute(name, value)
      }
      for (const child of node.children) {
        const shape = copy(child)
        if (shape) result.append(shape)
      }
      return result
    }
    const image = copy(logo)
    if (!image?.querySelector('path, circle, rect, line, ellipse, polygon, polyline, use')) continue
    const source = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(image))}`
    if (source.length < 65536) return source
  }
  return undefined
}

export { isSiteIcon } from "../../../../shared/site-icon"

export function conventionalSiteIcons(url?: string): string[] {
  try {
    const page = new URL(url || "")
    if (/^https?:$/.test(page.protocol)) return [`${page.origin}/favicon.ico`, `${page.origin}/apple-touch-icon.png`]
  } catch { /* Blank and local tabs use the globe. */ }
  return []
}
