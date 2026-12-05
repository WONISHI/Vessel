import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { Suspense, useEffect } from "react"
import { rememberPageContent } from "@/lib/page-transition"
import { PageSkeleton } from "@/components/ui/page-skeleton"
import { useStatusBarVisible } from "@/features/status-bar/visibility"
import "@/pages/debug/tools.css"

const Todos = lazyWithRetry(() => import("@/pages/todos"))
const Tools = lazyWithRetry(() => import("@/pages/debug/components/dev-tools-index").then(module => ({ default: module.DevToolsIndex })))
const tools = {
  json: lazyWithRetry(() => import("@/pages/debug/json").then(module => ({ default: module.JsonTool }))),
  color: lazyWithRetry(() => import("@/pages/debug/color").then(module => ({ default: module.ColorTool }))),
  "case-convert": lazyWithRetry(() => import("@/pages/debug/case-convert").then(module => ({ default: module.CaseConvertTool }))),
  base64: lazyWithRetry(() => import("@/pages/debug/base64").then(module => ({ default: module.Base64Tool }))),
  url: lazyWithRetry(() => import("@/pages/debug/url").then(module => ({ default: module.URLTool }))),
  translate: lazyWithRetry(() => import("@/pages/debug/translate")),
  ssh: lazyWithRetry(() => import("@/pages/debug/ssh")),
  database: lazyWithRetry(() => import("@/pages/debug/database")),
  network: lazyWithRetry(() => import("@/pages/debug/network")),
  proxy: lazyWithRetry(() => import("@/pages/debug/proxy"))
}

/** Full-page utilities overlay the current route; closing unmounts only the utility. */
export function FeaturePageOverlay({ feature, tool, onToolChange, onClose, standaloneBrowser = false }: { feature: "todos" | "devtools" | null; tool: string; onToolChange: (id: string) => void; onClose: () => void; standaloneBrowser?: boolean }) {
  const Tool = tools[tool as keyof typeof tools] ?? tools.json
  const statusVisible = useStatusBarVisible()
  const statusBarHeight = !standaloneBrowser && statusVisible ? 32 : 0
  useEffect(() => {
    if (feature) return rememberPageContent(feature === "todos" ? "feature:todos" : `feature:devtools:${tool}`)
    return undefined
  }, [feature, tool])
  return <Dialog open={feature !== null} modal={false} onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent showCloseButton={false} style={{ bottom: statusBarHeight, height: `calc(100dvh - 36px - ${statusBarHeight}px)` }} onInteractOutside={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()} className="feature-page-overlay !inset-x-0 !top-9 !z-[35] !m-0 flex !w-full !max-w-none !translate-x-0 !translate-y-0 flex-col gap-0 !rounded-none border-0 bg-background p-0 shadow-none !animate-none">
      <DialogTitle className="sr-only">{feature === "todos" ? "待办" : "开发工具"}</DialogTitle>
      <DialogDescription className="sr-only">覆盖在当前页面上的独立工具，关闭后继续使用原页面。</DialogDescription>
      <div className="flex h-full min-h-0 w-full [&>div]:!h-full [&>div]:!min-h-0">
        <Suspense fallback={<PageSkeleton />}>
          {feature === "todos" ? <Todos /> : feature === "devtools" ? <Tools selectedTool={tool} onSelectTool={onToolChange}><Suspense fallback={<PageSkeleton />}><Tool /></Suspense></Tools> : null}
        </Suspense>
      </div>
    </DialogContent>
  </Dialog>
}
