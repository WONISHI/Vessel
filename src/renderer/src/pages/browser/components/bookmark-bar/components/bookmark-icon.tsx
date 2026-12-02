import { Globe } from "lucide-react"
import { useEffect, useState } from "react"
import { discoverBookmarkIcons } from "./bookmark-icon-discovery"
import { conventionalSiteIcons, isSiteIcon } from "@/pages/browser/site-icon-candidates"

export type BookmarkIconResolved = (url: string, favicon: string, previous?: string) => void

/** Renders the bookmark icon component. */
export function BookmarkIcon({ url, favicon, discover = true, onResolved }: { url: string; favicon?: string; discover?: boolean; onResolved?: BookmarkIconResolved }) {
  const [failed, setFailed] = useState<string[]>([])
  const [discovered, setDiscovered] = useState<{ url: string; icons: string[] }>()
  const candidates = [favicon, ...(discover && discovered?.url === url ? discovered.icons : []), ...conventionalSiteIcons(url)]
  const iconUrl = candidates.find((source) => isSiteIcon(source) && !failed.includes(source))
  const needsDiscovery = discover && !iconUrl && discovered?.url !== url && /^https?:\/\//i.test(url)
  useEffect(() => {
    if (!needsDiscovery || !window.electronAPI?.readBookmarkIconPage) return
    let alive = true
    void discoverBookmarkIcons(url).then(icons => {
      if (alive) setDiscovered({ url, icons })
    })
    return () => { alive = false }
  }, [needsDiscovery, url])
  if (!iconUrl) {
    return (
      <Globe
        size={12}
        className="shrink-0 text-stone-400"
      />
    )
  }
  return (
    <img
      key={iconUrl}
      src={iconUrl}
      alt=""
      draggable={false}
      loading="lazy"
      className="size-3.5 shrink-0 object-contain"
      onLoad={() => { if (iconUrl !== favicon) onResolved?.(url, iconUrl, favicon) }}
      onError={() => setFailed(current => [...current, iconUrl])}
    />
  )
}
