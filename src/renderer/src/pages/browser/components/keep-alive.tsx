import { RouteLoading } from "@/components/ui/route-loading"
import { Globe } from "lucide-react"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { Suspense, useLayoutEffect, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { ActivitySurface } from "@/features/activity-dock/surface"
import { finishResourceLayerMotion, revealResourceBrowser, useResourceBrowser } from "@/features/resource-browser/state"

// 浏览器页（含 webview 管理）首次访问时才加载
const loadBrowserPage = async () => {
  void window.electronAPI.listBrowserExtensions?.().catch((error) => console.error("加载浏览器扩展失败", error))
  return import("@/pages/browser/index")
}
const BrowserPage = lazyWithRetry(loadBrowserPage)

/** 活动栏切换只隐藏浏览器，保留 guest、历史记录与表单状态。 */
export function BrowserKeepAlive() {
  const pathname = useLocation().pathname
  const navigate = useNavigate()
  const layer = useResourceBrowser()
  const redirect = layer.attached && /^\/browser(\/|$)/.test(pathname)
  useLayoutEffect(() => {
    if (!redirect) return
    revealResourceBrowser()
    void navigate("/resources", { replace: true })
  }, [redirect, navigate])
  const embedded = /^\/resources(\/|$)/.test(pathname) && layer.attached && Boolean(layer.host)
  const visible = (!layer.attached && pathname === "/browser") || (embedded && (layer.front === "browser" || Boolean(layer.motion)))
  const motion = embedded ? layer.motion : null
  const [visited, setVisited] = useState(visible)
  if (visible && !visited) setVisited(true)
  if (!visited && !visible) return null
  return (
    <ActivitySurface id="browser" visible={visible} viewport={embedded ? layer.host : undefined}
      layerMotion={motion ? motion.from === "browser" ? "outgoing" : "incoming" : undefined}
      onLayerMotionEnd={motion?.to === "browser" ? () => finishResourceLayerMotion(motion.id) : undefined}>
    <div hidden={!visible} data-vessel-browser-page className="h-full w-full min-w-0 min-h-0">
      <Suspense fallback={<RouteLoading activity={embedded ? undefined : "browser"} icon={<Globe />} title="正在加载浏览器" label="正在准备网页浏览环境，请稍候…" />}>
        <BrowserPage visible={visible} embedded={embedded} moving={Boolean(motion)} contentBounds={embedded ? layer.bounds : null} />
      </Suspense>
    </div>
    </ActivitySurface>
  )
}
