import { useEffect } from "react"
import { matchesShortcut } from "@vessel/utils"
import type { BrowserState } from "./use-browser-state"

/** Select adjacent tabs in the current normal/private window without closing search. */
export function useBrowserTabShortcuts({ tabs, tab, setActive, setInput }: BrowserState, enabled: boolean, ownsShortcuts: () => boolean) {
  useEffect(() => {
    if (!enabled) return
    let activeId = tab.id
    const select = (direction: -1 | 1) => {
      if (!ownsShortcuts()) return
      const index = tabs.findIndex(item => item.id === activeId)
      const target = index < 0 ? undefined : tabs[index + direction]
      if (!target) return
      activeId = target.id
      setActive(target.id)
      setInput(null)
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !ownsShortcuts()) return
      const direction = matchesShortcut(event, "browserPreviousTab") ? -1 : matchesShortcut(event, "browserNextTab") ? 1 : 0
      if (!direction) return
      event.preventDefault()
      if (!event.repeat) select(direction)
    }
    const off = window.electronAPI.onBrowserTabShortcut?.(select)
    window.addEventListener("keydown", keydown, true)
    return () => { off?.(); window.removeEventListener("keydown", keydown, true) }
  }, [enabled, ownsShortcuts, tabs, tab.id, setActive, setInput])
}
