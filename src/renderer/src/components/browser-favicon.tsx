import { Globe } from "lucide-react"
import { useState, type ReactNode } from "react"
import { conventionalSiteIcons, isSiteIcon } from "@/pages/browser/site-icon-candidates"

type Props = { url?: string; favicon?: string; candidates?: string[]; brand?: string; frozen?: boolean; icon?: ReactNode; revision?: number }

/** Scope failed sources to the current document so they can be retried after navigation. */
export function BrowserFavicon(props: Props) {
  return <SiteIcon key={`${props.url ?? ""}\n${props.revision ?? 0}`} {...props} />
}

function SiteIcon({ url, favicon, candidates = [], brand, frozen = false, icon }: Props) {
  const [loaded, setLoaded] = useState<string>()
  const [failed, setFailed] = useState<string[]>([])
  const source = !icon && url ? [...candidates, favicon, ...conventionalSiteIcons(url), brand].find((value) => isSiteIcon(value) && !failed.includes(value)) : undefined
  return (
    <span aria-label={frozen ? "标签页已冷冻，点击后重新加载" : undefined} data-frozen={frozen || undefined} className="relative inline-flex size-4 shrink-0 items-center justify-center">
      {frozen && <svg aria-hidden="true" data-frozen-ring className="pointer-events-none absolute text-stone-400 dark:text-stone-500" style={{ width: 24, height: 24, left: "50%", top: "50%", transform: "translate(-50%, -50%)" }} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="11" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 4.5" strokeLinecap="round" />
      </svg>}
      {icon ?? ((!source || loaded !== source) && <Globe size={14} className="text-green-600" />)}
      {source && (
        <img
          data-browser-favicon=""
          key={source}
          src={source}
          alt=""
          className={`absolute inset-0 size-4 object-contain ${loaded === source ? "" : "invisible"}`}
          onLoad={() => { setLoaded(source); requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("vessel-favicon-loaded", { detail: source }))) }}
          onError={() => setFailed((previous) => [...previous, source])}
        />
      )}
    </span>
  )
}
