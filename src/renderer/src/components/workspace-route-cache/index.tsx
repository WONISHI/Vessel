import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import { ActivitySurface } from "@/features/activity-dock/surface"
import { ActivityRouteView } from "@/features/activity-dock/route-view"
import { activityFromPath, type ActivityId } from "@/features/activity-dock/state"
import { useState } from "react"
import { useLocation, useOutlet } from "react-router-dom"

/** Keep visited activity route trees alive while navigating the main page. */
export function WorkspaceRouteCache() {
  const location = useLocation()
  const outlet = useOutlet()
  const current = activityFromPath(location.pathname)
  const [visited, setVisited] = useState<ActivityId[]>([])
  if (current && current !== "browser" && current !== "office" && !visited.includes(current)) setVisited([...visited, current])
  return <>
    {visited.map(id => {
      const visible = current === id
      return <ActivitySurface key={id} id={id} visible={visible}>
        <WorkspaceVisible.Provider value={visible}><ActivityRouteView id={id} visible={visible} /></WorkspaceVisible.Provider>
      </ActivitySurface>
    })}
    {!current && outlet}
  </>
}
