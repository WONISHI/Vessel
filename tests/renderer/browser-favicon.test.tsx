import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { BrowserFavicon } from "@/components/browser-favicon"
import { pageObserverScript } from "@/pages/browser/page-observer"
import { JSDOM } from "jsdom"

afterEach(cleanup)
it("tries the site icon after a declared icon fails, then renders a globe", () => {
  const { container } = render(<BrowserFavicon url="https://example.com/page" favicon="https://example.com/broken.svg" />)
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')?.src).toBe('https://example.com/favicon.ico')
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')?.src).toBe('https://example.com/apple-touch-icon.png')
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('svg')).not.toBeNull()
})
it("reports declared SVG icons without waiting for an Electron favicon event", () => {
  const dom = new JSDOM('<link rel="shortcut icon" href="/logo.svg">', { url: "https://example.com/", runScripts: "outside-only" })
  const report = vi.fn()
  Object.assign(dom.window, { vesselPageBridge: { report } })
  dom.window.eval(pageObserverScript)
  expect(report).toHaveBeenCalledWith('favicon', { icons: ['https://example.com/logo.svg'], brand: undefined })
  dom.window.close()
})

it("tries both SegmentFault declarations and falls back to the styled inline navbar logo", async () => {
  const url = 'https://segmentfault.com/a/1190000021360248'
  const cdn = 'https://static.segmentfault.com/main_site_next/prod/'
  const dom = new JSDOM(`
    <link rel="shortcut icon" href="${cdn}favicon.ico">
    <meta rel="apple-touch-icon" href="${cdn}touch-icon.png">
    <style>.text-primary { color: #00965e }</style>
    <header><nav><a href="/blogs" class="navbar-brand">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" class="text-primary">
        <title>SF</title><path d="M0 0H28V28H0Z" fill="currentColor" onclick="alert(1)" />
        <image href="https://example.com/unrelated.png"/><script>unsafe()</script>
      </svg>
    </a></nav></header>`, { url, runScripts: "outside-only" })
  const logo = dom.window.document.querySelector('svg')!
  Object.defineProperty(logo, 'getClientRects', { value: () => [{ width: 28, height: 28 }] })
  const report = vi.fn()
  Object.assign(dom.window, { vesselPageBridge: { report } })
  dom.window.eval(pageObserverScript)
  const { icons, brand } = report.mock.calls.find(([kind]) => kind === 'favicon')![1]
  expect(icons).toEqual([`${cdn}favicon.ico`, `${cdn}touch-icon.png`])
  const svg = decodeURIComponent(brand.split(',')[1])
  expect(svg).toContain('color="rgb(0, 150, 94)"')
  expect(svg).toContain('fill="currentColor"')
  expect(svg).not.toMatch(/onclick|<script|<image/)

  const loaded = vi.fn()
  window.addEventListener('vessel-favicon-loaded', loaded)
  try {
    const { container, rerender } = render(<BrowserFavicon url={url} candidates={icons} brand={brand} />)
    for (const source of [...icons, 'https://segmentfault.com/favicon.ico', 'https://segmentfault.com/apple-touch-icon.png']) {
      expect(container.querySelector('img')?.getAttribute('src')).toBe(source)
      fireEvent.error(container.querySelector('img')!)
    }
    const image = container.querySelector('img')!
    expect(image.getAttribute('src')).toBe(brand)
    fireEvent.load(image)
    await waitFor(() => expect(loaded).toHaveBeenCalledWith(expect.objectContaining({ detail: brand })))
    rerender(<BrowserFavicon url={url} candidates={icons} brand={brand} revision={1} />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe(`${cdn}favicon.ico`)
  } finally {
    window.removeEventListener('vessel-favicon-loaded', loaded)
    dom.window.close()
  }
})
