import { useEffect, type ReactNode } from "react"
import { useLocation } from "react-router-dom"
import { activityFromPath, focusActivity, setMainActivity } from "./state"
import { getResourceBrowser } from "@/features/resource-browser/state"
import "./style.css"

/** Preserve activity focus and the page host without draggable activity panels. */
export function ActivityDockLayout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  useEffect(() => {
    try { localStorage.removeItem("vessel-activity-docks-v1") } catch { /* Storage can be unavailable. */ }
  }, [])
  useEffect(() => {
    const layer = getResourceBrowser()
    setMainActivity(/^\/resources(\/|$)/.test(pathname) && layer.attached && layer.host ? layer.motion ? undefined : layer.front : activityFromPath(pathname))
  }, [pathname])
  const focus = () => { if (!activityFromPath(pathname)) focusActivity(undefined) }
  return <div className="activity-main-area" onPointerDownCapture={focus} onFocusCapture={focus}>{children}</div>
}
