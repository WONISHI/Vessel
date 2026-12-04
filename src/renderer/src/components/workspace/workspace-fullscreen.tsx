import { useSidebar } from "@/components/ui/sidebar"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { WorkspaceFullscreen, type WorkspaceFullscreenControl } from "./workspace-fullscreen-state"
import { usePageFullscreen } from "@/features/layout/page-fullscreen"
import { useActivityShortcutGuard } from "@/features/activity-dock/context"
import { matchesShortcut } from "@vessel/utils"
import { useActivityFocus } from "@/features/activity-dock/state"

/** Keep fullscreen local to a workspace so cached projects retain their own layout. */
export function WorkspaceFullscreenProvider({ active, shortcutEnabled = true, children }: { active: boolean; shortcutEnabled?: boolean; children: ReactNode }) {
  const ownsShortcuts = useActivityShortcutGuard()
  const focusedActivity = useActivityFocus()
  const { open, openMobile, setOpen, setOpenMobile } = useSidebar()
  const [fullscreen, setFullscreen] = useState(false)
  usePageFullscreen(fullscreen, active)
  const previous = useRef({ open, openMobile })
  const host = useRef<HTMLDivElement>(null)
  const change = useCallback((next: boolean) => {
    if (next === fullscreen) return
    if (next) {
      previous.current = { open, openMobile }
      setOpen(false)
      setOpenMobile(false)
    } else {
      setOpen(previous.current.open)
      setOpenMobile(previous.current.openMobile)
    }
    setFullscreen(next)
  }, [fullscreen, open, openMobile, setOpen, setOpenMobile])
  useEffect(() => {
    if (!active) return
    const visible = () => {
      if (!host.current) return false
      for (let node: HTMLElement | null = host.current; node; node = node.parentElement) {
        if (node.hidden || getComputedStyle(node).display === "none") return false
      }
      return true
    }
    const report = (event: Event) => {
      if (!visible()) return
      const callback = (event as CustomEvent<WorkspaceFullscreenControl>).detail
      if (typeof callback === "function") callback(fullscreen, change)
    }
    // Resources share this provider and the menu action, but Ctrl+F11 is workspace-only.
    const eligible = () => shortcutEnabled && ownsShortcuts() && visible()
    const toggle = () => { if (eligible()) change(!fullscreen) }
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matchesShortcut(event, "pageFullscreen") || !eligible()) return
      event.preventDefault()
      if (!event.repeat) toggle()
    }
    window.addEventListener("keydown", keydown, true)
    const off = eligible() ? window.electronAPI.onPageFullscreenShortcut?.(toggle) : undefined
    window.addEventListener("vessel:request-workspace-fullscreen", report)
    return () => {
      off?.()
      window.removeEventListener("keydown", keydown, true)
      window.removeEventListener("vessel:request-workspace-fullscreen", report)
    }
  }, [active, shortcutEnabled, fullscreen, change, ownsShortcuts, focusedActivity])
  return <WorkspaceFullscreen.Provider value={fullscreen}><div ref={host} className="contents">{children}</div></WorkspaceFullscreen.Provider>
}
