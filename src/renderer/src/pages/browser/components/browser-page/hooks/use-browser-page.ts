import { useBrowserState } from "@/pages/browser/components/browser-page/hooks/use-browser-state"
import { useBrowserActions } from "@/pages/browser/components/browser-page/hooks/use-browser-actions"
import { useDetachTab } from "@/pages/browser/use-detach-tab"
import { useState } from "react"

/** 汇总浏览器页所需的全部状态与操作 */
export function useBrowserPage(visible: boolean, embedded = false, moving = false) {
  const base = useBrowserState(visible)
  const [embeddedFullscreen, setEmbeddedFullscreen] = useState(true)
  const [wasEmbedded, setWasEmbedded] = useState(embedded)
  if (wasEmbedded !== embedded) { setWasEmbedded(embedded); if (embedded) setEmbeddedFullscreen(true) }
  // Content fullscreen is separate from the browser page's global chrome preference.
  const state = { ...base, browserFullscreen: embedded ? embeddedFullscreen : base.browserFullscreen, setBrowserFullscreen: embedded ? setEmbeddedFullscreen : base.setBrowserFullscreen }
  useDetachTab(state)
  const actions = useBrowserActions(state, visible, embedded, moving)
  return { ...state, ...actions }
}

export type BrowserPageModel = ReturnType<typeof useBrowserPage>
