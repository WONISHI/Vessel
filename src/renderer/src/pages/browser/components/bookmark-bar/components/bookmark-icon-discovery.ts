import { declaredSiteIcons } from "@/pages/browser/site-icon-candidates"

type IconPage = { url: string; head: string }

/** Parse the page head in an inert template so its scripts and resources are never loaded. */
export function bookmarkIconLinks({ url, head }: IconPage): string[] {
  const template = document.createElement("template")
  template.innerHTML = head
  const resolveUrl = (href: string, base: string) => {
    try {
      const target = new URL(href, base)
      if (/^https?:$/.test(target.protocol) && !target.username && !target.password) return target.href
    } catch { /* Ignore malformed declarations. */ }
    return ""
  }
  const base = resolveUrl(template.content.querySelector("base[href]")?.getAttribute("href") ?? "", url) || url
  return declaredSiteIcons(template.content, base)
}

const pending = new Map<string, Promise<string[]>>()
const cache = new Map<string, { icons: string[]; expires: number }>()
const queue: (() => void)[] = []
let active = 0

/** Limit background page lookups during bulk imports or fast scrolling. */
export function discoverBookmarkIcons(url: string): Promise<string[]> {
  const running = pending.get(url)
  if (running) return running
  const cached = cache.get(url)
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.icons)
  const request = new Promise<string[]>(resolve => {
    const start = () => {
      active++
      void Promise.resolve().then(() => window.electronAPI?.readBookmarkIconPage?.(url))
        .then(page => page ? bookmarkIconLinks(page) : [])
        .catch((): string[] => [])
        .then(icons => {
          cache.delete(url)
          cache.set(url, { icons, expires: Date.now() + (icons.length ? 60 * 60_000 : 60_000) })
          if (cache.size > 512) cache.delete(cache.keys().next().value!)
          resolve(icons)
        })
        .finally(() => {
          pending.delete(url)
          active--
          queue.shift()?.()
        })
    }
    if (active < 4) start()
    else queue.push(start)
  })
  pending.set(url, request)
  return request
}
