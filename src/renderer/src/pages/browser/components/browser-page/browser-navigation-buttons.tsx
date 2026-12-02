import { Button } from "@/components/ui/button"
import { stopGuestLoading, withGuest } from "@/pages/browser/guest-lifecycle"
import { ArrowLeft, ArrowRight, RotateCw, X } from "lucide-react"
import { toast } from "sonner"
import type { BrowserPageModel } from "./hooks/use-browser-page"

export function BrowserNavigationButtons({ b }: { b: Pick<BrowserPageModel, "tab" | "views" | "reloadTab" | "update"> }) {
  const { tab, views, reloadTab, update } = b
  return <>
    <Button variant="ghost" size="icon" data-title="后退" aria-label="后退" disabled={!tab.back}
      onClick={() => withGuest(views.current.get(tab.id), guest => guest.goBack())}>
      <ArrowLeft />
    </Button>
    <Button variant="ghost" size="icon" data-title="前进" aria-label="前进" disabled={!tab.forward}
      onClick={() => withGuest(views.current.get(tab.id), guest => guest.goForward())}>
      <ArrowRight />
    </Button>
    <Button variant="ghost" size="icon" data-title={tab.loading ? "停止" : "刷新（F5）"}
      aria-label={tab.loading ? "停止加载" : "刷新页面"} disabled={!tab.url}
      onClick={() => {
        if (tab.loading) {
          void stopGuestLoading(views.current.get(tab.id)).then(stopped => {
            if (stopped) update(tab.id, { loading: false })
          }).catch(error => toast.error("停止加载失败", { description: String(error) }))
        } else reloadTab(tab.id)
      }}>
      {tab.loading ? <X /> : <RotateCw />}
    </Button>
  </>
}
