import { createElement, memo, useMemo, useState } from "react"
import { AppRouterContext, useRouter, type AppRouteRecordRaw } from "@vessel/react-router"
import { createPath, Outlet, useLocation, useRoutes, type Location, type RouteObject } from "react-router-dom"
import { activityPath, type ActivityId } from "./state"

function routeObject(record: AppRouteRecordRaw): RouteObject {
  return { path: record.path, index: record.index, element: record.component ? createElement(record.component) : record.element ?? <Outlet />, children: record.children?.map(routeObject) } as RouteObject
}
function Routes({ routes, location }: { routes: RouteObject[]; location: Location }) { return useRoutes(routes, location) }

/** Hidden activities retain their last route; navigation always uses the main router. */
export const ActivityRouteView = memo(function ActivityRouteView({ id, visible }: { id: ActivityId; visible: boolean }) {
  const router = useRouter()
  const outerLocation = useLocation()
  const [location, setLocation] = useState(outerLocation)
  if (visible && location.key !== outerLocation.key) setLocation(outerLocation)
  const current = visible ? outerLocation : location
  const base = activityPath(id)
  const records = router.routes.flatMap(route => route.children ?? [])
  const record = records.find(route => route.path === base) ?? router.routes.find(route => route.path === base)
  const routes = useMemo(() => record ? [routeObject(record)] : [], [record])
  const scopedRouter = useMemo(() => new Proxy(router, { get(target, property) {
    if (property === "currentRoute") return target.resolve(createPath(current))
    const value = Reflect.get(target, property)
    return typeof value === "function" ? value.bind(target) : value
  } }), [router, current])
  return <AppRouterContext.Provider value={scopedRouter as React.ContextType<typeof AppRouterContext>}>
    <Routes routes={routes} location={current} />
  </AppRouterContext.Provider>
})
