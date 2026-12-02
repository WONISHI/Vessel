import type { AppRouter } from "@vessel/react-router"

export const LAST_ROUTE_KEY = "navigation:last-route"
let savedStartupRoute = false
export const hasSavedStartupRoute = () => savedStartupRoute

export async function readLastProjectPage(): Promise<"/resources" | "/git" | null> {
  try {
    const route = await window.electronAPI.getAppState<unknown>(LAST_ROUTE_KEY)
    if (typeof route !== "string") return null
    if (/^\/resources(?:\/file)?\/?(?:[?#]|$)/.test(route)) return "/resources"
    if (/^\/git\/?(?:[?#]|$)/.test(route)) return "/git"
    return null
  } catch { return null }
}

function internalRoute(value: unknown): value is string {
  return typeof value === "string" && value.length <= 16384 && value.startsWith("/") && !value.startsWith("//") && !/[\\\r\n\0]/.test(value)
}

/** Restore before rendering; persist only successful, registered application routes. */
export function installRoutePersistence(router: AppRouter) {
  let initial = true
  let lastWritten = ""
  let writes = Promise.resolve()
  savedStartupRoute = false
  router.beforeEach(async to => {
    if (!initial) return true
    initial = false
    if (new URLSearchParams(window.location.search).has('dataDomain') || to.fullPath !== '/') return true
    try {
      const saved = await window.electronAPI.getAppState<unknown>(LAST_ROUTE_KEY)
      if (typeof saved === "string" && /^\/login(\/|\?|$)/.test(saved)) return true
      savedStartupRoute = saved !== null && saved !== undefined
      if (!internalRoute(saved) || !router.resolve(saved).matched.length) return true
      // Explicit navigation (including a window reload) takes precedence over restoration.
      if (to.fullPath === "/" && saved !== "/" && !new URLSearchParams(window.location.search).has('dataDomain')) return saved
    } catch (error) {
      console.error("读取上次页面失败", error)
    }
    return true
  })
  router.afterEach((to, _from, failure) => {
    if (/^\/login(\/|$)/.test(to.path)) return
    if (failure || !to.matched.length || !internalRoute(to.fullPath) || lastWritten === to.fullPath) return
    lastWritten = to.fullPath
    // Router readiness must never await a remote write. Preserve navigation order in the background.
    writes = writes.then(() => window.electronAPI.setAppState(LAST_ROUTE_KEY, to.fullPath)).catch(error => {
      if (lastWritten === to.fullPath) lastWritten = ''
      console.error("保存当前页面失败", error)
    })
  })
}
