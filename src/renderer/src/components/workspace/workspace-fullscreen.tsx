import { useSidebar } from "@/components/ui/sidebar"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { WorkspaceFullscreen, type WorkspaceFullscreenControl } from "./workspace-fullscreen-state"

/** Keep fullscreen local to a workspace so cached projects retain their own layout. */
export function WorkspaceFullscreenProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const { open, openMobile, setOpen, setOpenMobile } = useSidebar()
  const [fullscreen, setFullscreen] = useState(false)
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
    const report = (event: Event) => {
      if (!host.current) return
      for (let node: HTMLElement | null = host.current; node; node = node.parentElement) {
        if (node.hidden || getComputedStyle(node).display === "none") return
      }
      const callback = (event as CustomEvent<WorkspaceFullscreenControl>).detail
      if (typeof callback === "function") callback(fullscreen, change)
    }
    window.addEventListener("vessel:request-workspace-fullscreen", report)
    return () => window.removeEventListener("vessel:request-workspace-fullscreen", report)
  }, [active, fullscreen, change])
  return <WorkspaceFullscreen.Provider value={fullscreen}><div ref={host} className="contents">{children}</div></WorkspaceFullscreen.Provider>
}
