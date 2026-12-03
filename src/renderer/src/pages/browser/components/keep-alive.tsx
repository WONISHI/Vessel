import { RouteLoading } from "@/components/ui/route-loading"
import { Globe } from "lucide-react"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { Suspense, useState } from "react"
import { useLocation } from "react-router-dom"
import { ActivitySurface } from "@/features/activity-dock/surface"
import { useIsActivityDocked } from "@/features/activity-dock/state"

// 浏览器页（含 webview 管理）首次访问时才加载
const loadBrowserPage = async () => {
  void window.electronAPI.listBrowserExtensions?.().catch((error) => console.error("加载浏览器扩展失败", error))
  return import("@/pages/browser/index")
}
const BrowserPage = lazyWithRetry(loadBrowserPage)

/** 活动栏切换只隐藏浏览器，保留 guest、历史记录与表单状态。 */
export function BrowserKeepAlive() {
  const pathname = useLocation().pathname
  const docked = useIsActivityDocked("browser") && !pathname.startsWith("/login")
  const visible = pathname === "/browser" || docked
  const [visited, setVisited] = useState(visible)
  if (visible && !visited) setVisited(true)
  if (!visited && !visible) return null
  return (
    <ActivitySurface id="browser" visible={pathname === "/browser"}>
    <div hidden={!visible} data-vessel-browser-page className="h-full w-full min-w-0 min-h-0">
      <Suspense fallback={<RouteLoading activity="browser" icon={<Globe />} title="正在加载浏览器" label="正在准备网页浏览环境，请稍候…" />}>
        <BrowserPage visible={visible} />
      </Suspense>
    </div>
    </ActivitySurface>
  )
}
