import { useEffect, type RefObject } from "react"
import type { WebviewTag } from "electron"
import type { Tab } from "./components/index-shared"
import { devServerError } from "./dev-server-error"

/** Subscribe only after the persisted opt-in is loaded, and detach immediately on disabling. */
export function useBrowserErrorAlerts(viewRef: RefObject<WebviewTag | null>, id: string, updateRef: RefObject<(id: string, value: Partial<Tab>) => void>) {
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    let alive = true, revision = 0
    const message = (event: Electron.ConsoleMessageEvent) => {
      const error = devServerError(view.src, event.message, event.level)
      if (error) updateRef.current(id, { devError: error })
    }
    const refresh = () => {
      const request = ++revision
      view.removeEventListener("console-message", message)
      updateRef.current(id, { devError: undefined })
      void window.electronAPI?.getSettings?.().then(settings => {
        if (alive && request === revision && settings.browserErrorAlertsEnabled === true) view.addEventListener("console-message", message)
      }).catch(console.error)
    }
    refresh()
    window.addEventListener("vessel:settings-saved", refresh)
    return () => { alive = false; revision++; view.removeEventListener("console-message", message); window.removeEventListener("vessel:settings-saved", refresh) }
  }, [viewRef, id, updateRef])
}
