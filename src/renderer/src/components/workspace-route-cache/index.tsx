import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import { ActivitySurface } from "@/features/activity-dock/surface"
import { ActivityRouteView } from "@/features/activity-dock/route-view"
import { activityFromPath, focusDockedActivity, useActivityDocks, type ActivityId } from "@/features/activity-dock/state"
import { useState } from "react"
import { useLocation, useOutlet } from "react-router-dom"

/** Each activity has one route tree, on the main page or docked in a sheet. */
export function WorkspaceRouteCache() {
  const location = useLocation()
  const outlet = useOutlet()
  const current = activityFromPath(location.pathname)
  const { docks } = useActivityDocks()
  const activeDocks = location.pathname.startsWith("/login") ? [] : docks
  const [visited, setVisited] = useState<ActivityId[]>([])
  const visibleIds = [...activeDocks.map(dock => dock.id), ...(current ? [current] : [])].filter(id => id !== "browser" && id !== "office")
  if (visibleIds.some(id => !visited.includes(id))) setVisited([...new Set([...visited, ...visibleIds])])
  return <>
    {visited.map(id => {
      const docked = activeDocks.some(dock => dock.id === id)
      const visible = current === id
      return <ActivitySurface key={id} id={id} visible={visible}>
        <WorkspaceVisible.Provider value={visible || docked}><ActivityRouteView id={id} docked={docked} visible={visible} /></WorkspaceVisible.Provider>
      </ActivitySurface>
    })}
    {current && activeDocks.some(dock => dock.id === current) && <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 text-xs text-muted-foreground"><p>当前功能已在面板中打开</p><button className="rounded border px-3 py-1.5" onClick={() => focusDockedActivity(current)}>聚焦面板</button></div>}
    {!current && outlet}
  </>
}
