import { Globe } from "lucide-react"
import { useState } from "react"

/** Renders the bookmark icon component. */
export function BookmarkIcon({ url, favicon }: { url: string; favicon?: string }) {
  const [failed, setFailed] = useState<string[]>([])
  const candidates = [favicon]
  if (url && /^https?:\/\//i.test(url)) {
    try {
      const origin = new URL(url).origin
      candidates.push(`${origin}/favicon.ico`, `${origin}/apple-touch-icon.png`)
    } catch { /* Invalid addresses use the default globe. */ }
  }
  const iconUrl = candidates.find((source) => source && !failed.includes(source))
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
      className="size-3.5 shrink-0 object-contain"
      onError={() => setFailed(current => [...current, iconUrl])}
    />
  )
}
