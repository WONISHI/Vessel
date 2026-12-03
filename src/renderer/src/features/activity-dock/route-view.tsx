import { createElement, memo, useCallback, useContext, useLayoutEffect, useMemo, useState } from "react"
import { AppRouterContext, useRouter, type AppRouteRecordRaw } from "@vessel/react-router"
import { createPath, Outlet, UNSAFE_NavigationContext, useLocation, useNavigate, useRoutes, type Location, type RouteObject, type To } from "react-router-dom"
import { activityPath, rememberActivityLocation, type ActivityId } from "./state"

function routeObject(record: AppRouteRecordRaw): RouteObject {
  return { path: record.path, index: record.index, element: record.component ? createElement(record.component) : record.element ?? <Outlet />, children: record.children?.map(routeObject) } as RouteObject
}
function Routes({ routes, location }: { routes: RouteObject[]; location: Location }) { return useRoutes(routes, location) }

/** A dock owns its in-page routes; opening a file must not replace the main activity. */
export const ActivityRouteView = memo(function ActivityRouteView({ id, docked, visible }: { id: ActivityId; docked: boolean; visible: boolean }) {
  const router = useRouter()
  const outerLocation = useLocation()
  const navigation = useContext(UNSAFE_NavigationContext)
  const navigate = useNavigate()
  const base = activityPath(id)
  const [location, setLocation] = useState<Location>(() => visible ? outerLocation : { pathname: base, search: "", hash: "", state: null, key: crypto.randomUUID() })
  if (visible && !docked && location.key !== outerLocation.key) setLocation(outerLocation)
  useLayoutEffect(() => { rememberActivityLocation(id, createPath(visible && !docked ? outerLocation : location)) }, [id, docked, location, outerLocation, visible])
  const records = router.routes.flatMap(route => route.children ?? [])
  const record = records.find(route => route.path === base) ?? router.routes.find(route => route.path === base)
  const routes = useMemo(() => record ? [routeObject(record)] : [], [record])
  const local = useCallback((to: To, replace = false, state: unknown = null) => {
    const target = typeof to === "string" ? new URL(to, `https://vessel.local${location.pathname}${location.search}`) : to
    const path = target.pathname || location.pathname
    if (!docked || !(path === base || path.startsWith(`${base}/`))) { void navigate(to, { replace, state }); return }
    setLocation({ pathname: path, search: target.search || "", hash: target.hash || "", state, key: crypto.randomUUID() })
  }, [base, docked, location.pathname, location.search, navigate])
  const scopedRouter = useMemo(() => new Proxy(router, { get(target, property) {
    if (property === "currentRoute") return target.resolve(createPath(location))
    if (property === "push" || property === "replace") return (to: Parameters<typeof router.push>[0]) => {
      const resolved = target.resolve(to)
      if (docked && (resolved.path === base || resolved.path.startsWith(`${base}/`))) { local(resolved.fullPath, property === "replace", resolved.state); return Promise.resolve() }
      return property === "push" ? target.push(to) : target.replace(to)
    }
    const value = Reflect.get(target, property)
    return typeof value === "function" ? value.bind(target) : value
  } }), [router, base, docked, location, local])
  const scopedNavigation = useMemo(() => ({ ...navigation, navigator: { ...navigation.navigator, push: (to: To, state: unknown) => local(to, false, state), replace: (to: To, state: unknown) => local(to, true, state) } }), [navigation, local])
  return <AppRouterContext.Provider value={scopedRouter as React.ContextType<typeof AppRouterContext>}>
    <UNSAFE_NavigationContext.Provider value={scopedNavigation}>
      <Routes routes={routes} location={visible && !docked ? outerLocation : location} />
    </UNSAFE_NavigationContext.Provider>
  </AppRouterContext.Provider>
})
