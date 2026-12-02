import { useEffect, useState } from "react"

export function useTabGrouping() {
  return useBrowserGroupingSetting("browserGroupSameDomain", true)
}

export function useBrowserGroupingSetting(key: "browserGroupSameDomain" | "browserGroupBookmarksSameDomain", defaultValue: boolean) {
  const [enabled, setEnabled] = useState(defaultValue)
  useEffect(() => {
    let alive = true
    let revision = 0
    const refresh = () => {
      const request = ++revision
      void window.electronAPI?.getSettings?.().then(settings => {
        if (alive && request === revision) setEnabled(settings[key] ?? defaultValue)
      }).catch(console.error)
    }
    refresh()
    window.addEventListener("vessel:settings-saved", refresh)
    return () => { alive = false; window.removeEventListener("vessel:settings-saved", refresh) }
  }, [key, defaultValue])
  return enabled
}
