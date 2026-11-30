import { toast } from "sonner"
import { showCopyFeedback } from "@/lib/copy-feedback"

export const copy = async (text: string, button?: HTMLButtonElement) => {
  try {
    await navigator.clipboard.writeText(text)
    if (button) showCopyFeedback(button)
    else toast.success("已复制")
    return true
  } catch {
    toast.error("复制失败，请重试")
    return false
  }
}
