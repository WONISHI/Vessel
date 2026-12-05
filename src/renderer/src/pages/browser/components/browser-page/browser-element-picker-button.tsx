import { Button } from "@/components/ui/button"
import { createElementPickerScript } from "@/pages/browser/element-picker"
import { withGuest } from "@/pages/browser/guest-lifecycle"
import { SquareDashedMousePointer } from "lucide-react"
import type { BrowserPageModel } from "./hooks/use-browser-page"

/** Share the same inspector in the regular toolbar and fullscreen quick controls. */
export function BrowserElementPickerButton({ b, onActivated }: { b: Pick<BrowserPageModel, "tab" | "views">; onActivated?: () => void }) {
  return <Button variant="ghost" size="icon" aria-label="查看元素信息" data-title="查看元素信息（Esc 退出，再次点击关闭）" disabled={!b.tab.url}
    onClick={() => {
      void withGuest(b.views.current.get(b.tab.id), guest => guest.executeJavaScript(createElementPickerScript(b.tab.faviconColor))
        .then(() => onActivated?.())
        .catch(error => window.alert(`无法查看元素：${String(error)}`)))
    }}>
    <SquareDashedMousePointer />
  </Button>
}
