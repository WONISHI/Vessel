import type { HistoryEntry } from "@vessel/type"
import { conventionalSiteIcons, isSiteIcon } from "@/pages/browser/site-icon-candidates"
import { Globe } from "lucide-react"
import { useState } from "react"

/** Renders the site icon component. */
export function SiteIcon({ entry }: { entry: HistoryEntry }) {
  const fallback = conventionalSiteIcons(entry.url)[0]
  const [source, setSource] = useState<string | undefined>(isSiteIcon(entry.favicon) ? entry.favicon : fallback)
  return (
    <span className="relative flex size-5 shrink-0 items-center justify-center rounded bg-green-50 text-green-600">
      <Globe size={14} />
      {source && (
        <img
          src={source}
          loading="lazy"
          alt=""
          className="absolute size-4 bg-green-50 object-contain"
          onError={() => setSource(source === fallback ? undefined : fallback)}
        />
      )}
    </span>
  )
}
