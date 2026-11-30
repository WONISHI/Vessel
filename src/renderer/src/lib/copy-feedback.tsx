import "./copy-feedback.css"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { createRoot } from "react-dom/client"

const active = new Map<HTMLButtonElement, () => void>()

/** Keep feedback outside editor content and clear it when the source disappears. */
export function showCopyFeedback(button: HTMLButtonElement, code = false) {
  active.get(button)?.()
  if (!button.isConnected) return
  const layer = document.createElement("div")
  document.body.append(layer)
  const root = createRoot(layer)
  const bounds = button.getBoundingClientRect()
  const title = button.getAttribute("data-title")
  // Restart the short pulse even when the same button is copied repeatedly.
  void button.offsetWidth
  button.dataset.copyFeedback = "true"
  const icon = button.querySelector("svg")?.getBoundingClientRect()
  if (icon?.width && icon.height) {
    button.style.setProperty("--copy-check-left", `${icon.left - bounds.left + icon.width / 2}px`)
    button.style.setProperty("--copy-check-top", `${icon.top - bounds.top + icon.height / 2}px`)
  }
  if (code) button.dataset.copied = "true"
  button.removeAttribute("data-title")
  if (code) button.setAttribute("aria-label", "已复制代码")
  let disposed = false
  const observer = new MutationObserver(() => { if (!button.isConnected) dispose() })
  const dispose = () => {
    if (disposed) return
    disposed = true
    clearTimeout(timer)
    observer.disconnect()
    document.removeEventListener("scroll", dispose, true)
    window.removeEventListener("resize", dispose)
    active.delete(button)
    button.style.removeProperty("--copy-check-left")
    button.style.removeProperty("--copy-check-top")
    delete button.dataset.copyFeedback
    delete button.dataset.copied
    if (title !== null && !button.hasAttribute("data-title")) button.setAttribute("data-title", title)
    if (code) { button.dataset.title = "复制代码"; button.setAttribute("aria-label", "复制代码") }
    // Editor cleanup can run inside another React root's commit.
    queueMicrotask(() => root.unmount())
    layer.remove()
  }
  active.set(button, dispose)
  observer.observe(document.body, { childList: true, subtree: true })
  document.addEventListener("scroll", dispose, true)
  window.addEventListener("resize", dispose)
  root.render(
    <TooltipProvider delayDuration={0}>
      <Tooltip open>
        <TooltipTrigger asChild>
          <span aria-hidden="true" style={{ position: "fixed", left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height, pointerEvents: "none" }} />
        </TooltipTrigger>
        <TooltipContent className="z-[400]" side="top" sideOffset={6} onPointerDownOutside={event => event.preventDefault()}>已复制</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
  const timer = setTimeout(dispose, 1000)
}

export function clearCopyFeedback(editor: HTMLElement) {
  for (const [button, dispose] of active) if (editor.contains(button) || !button.isConnected) dispose()
}
