import { useSyncExternalStore } from "react"

const snapshot = () => document.documentElement.classList.contains("dark")
const subscribe = (notify: () => void) => {
  const observer = new MutationObserver(notify)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}

/** Tracks the applied appearance for embedded renderers that do not inherit CSS colors. */
export function useDarkAppearance() {
  // React rechecks the snapshot on subscription and when a retained view resumes,
  // covering changes between render and subscription that a plain effect misses.
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
