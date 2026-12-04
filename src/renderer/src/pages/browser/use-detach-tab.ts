import { useEffect, useLayoutEffect, useRef } from "react"
import { toast } from "@/components/ui/sonner"
import { newTab } from "./components/index-shared"
import type { BrowserState } from "./components/browser-page/hooks/use-browser-state"

type DetachState = Pick<BrowserState, "tab" | "views" | "incognito" | "setTabs" | "setActive" | "setInput" | "setSplit" | "setDevtoolsOpen">

export function useDetachTab(state: DetachState) {
  const pending = useRef(false)
  const active = useRef(state.tab.id)
  useLayoutEffect(() => { active.current = state.tab.id }, [state.tab.id])
  useEffect(() => {
    const detach = async () => {
      if (pending.current) return
      pending.current = true
      const { tab, views, incognito, setTabs, setActive, setInput, setSplit, setDevtoolsOpen } = state
      try {
        const view = views.current.get(tab.id)
        const guestId = view?.isConnected ? view.getWebContentsId() : undefined
        await window.electronAPI.detachBrowserTab({ tab: { id: tab.id, title: tab.title, url: tab.url, favicon: tab.favicon, faviconColor: tab.faviconColor, zoom: tab.zoom }, guestId, private: incognito })
        let successor = ""
        setTabs(current => {
          const index = current.findIndex(item => item.id === tab.id)
          if (index < 0) return current
          const remaining = current.filter(item => item.id !== tab.id)
          if (!remaining.length) remaining.push(newTab())
          successor = (remaining[index] ?? remaining.at(-1))!.id
          return remaining
        })
        setSplit(pair => pair && (pair.left === tab.id || pair.right === tab.id) ? null : pair)
        if (active.current === tab.id && successor) { setActive(successor); setInput(null); setDevtoolsOpen(false) }
      } catch (error) { toast.error("独立窗口打开失败", { description: String(error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") }) }
      finally { pending.current = false }
    }
    const request = () => { void detach() }
    window.addEventListener("vessel-browser-detach-tab", request)
    return () => window.removeEventListener("vessel-browser-detach-tab", request)
  }, [state])
}
