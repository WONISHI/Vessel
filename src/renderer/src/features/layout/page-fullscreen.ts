import { useLayoutEffect, useRef, useSyncExternalStore } from "react"

const owners = new Set<symbol>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const snapshot = () => owners.size > 0

/** Page fullscreen is temporary, not a persisted layout preference. Each visible page owns
 * its suppression so leaving/unmounting a cached page cannot hide another page's chrome.
 * Keep the saved choices intact: exiting restores even an already-hidden activity/status bar.
 */
export function usePageFullscreen(fullscreen: boolean, active = true) {
  const owner = useRef(Symbol("page-fullscreen"))
  useLayoutEffect(() => {
    if (!fullscreen || !active) return
    const token = owner.current
    owners.add(token)
    listeners.forEach(listener => listener())
    return () => {
      owners.delete(token)
      listeners.forEach(listener => listener())
    }
  }, [fullscreen, active])
}

export function usePageFullscreenActive() {
  return useSyncExternalStore(subscribe, snapshot, () => false)
}
