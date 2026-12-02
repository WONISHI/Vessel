import type { BrowserBookmark } from "@vessel/type"
import { isSiteIcon } from "../../../../../../../shared/site-icon"

export type ImportedBookmark = BrowserBookmark

/** Normalized form used to detect duplicates (`https://a.com` and `https://a.com/` are the same bookmark). */
export function bookmarkKey(url: string): string {
  try { return new URL(url).href } catch { return url }
}

/** Reads the Netscape bookmark HTML exported by Chrome, Edge, Firefox and Safari; folders are flattened and non-http(s) links ignored. */
export function parseBookmarkHtml(html: string): ImportedBookmark[] {
  const document = new DOMParser().parseFromString(html, "text/html")
  const seen = new Set<string>()
  const result: ImportedBookmark[] = []
  for (const anchor of document.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href")?.trim() ?? ""
    if (!/^https?:\/\//i.test(href)) continue
    let host: string
    try { host = new URL(href).host } catch { continue }
    const key = bookmarkKey(href)
    if (seen.has(key)) continue
    seen.add(key)
    const favicon = [anchor.getAttribute("icon"), anchor.getAttribute("icon_uri")].find(isSiteIcon)
    result.push({ url: href, title: (anchor.textContent ?? "").trim().slice(0, 200) || host, ...(favicon ? { favicon } : {}) })
  }
  return result
}
