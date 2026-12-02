import { useEffect, useState } from "react"

export type BrowserChrome = { toolbarCollapsed: boolean; browserFullscreen: boolean }

/** Supplies the active browser layout to controls in the shared title bar. */
export function useBrowserChrome(enabled: boolean): BrowserChrome {
  const [chrome, setChrome] = useState<BrowserChrome>({ toolbarCollapsed: false, browserFullscreen: false })
  useEffect(() => {
    if (!enabled) return
    const update = (event: Event) => setChrome((event as CustomEvent<BrowserChrome>).detail)
    window.addEventListener("vessel-browser-chrome-state", update)
    window.dispatchEvent(new Event("vessel-browser-request-chrome-state"))
    return () => window.removeEventListener("vessel-browser-chrome-state", update)
  }, [enabled])
  return chrome
}
