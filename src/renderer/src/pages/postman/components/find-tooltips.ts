import type { editor } from "monaco-editor"

/** Monaco's own find-button hovers are clipped by the response split pane. */
export function installApiFindTooltips(instance: editor.IStandaloneCodeEditor) {
  const root = instance.getDomNode()
  if (!root) return
  const annotate = (event: Event) => {
    const control = event.target instanceof Element ? event.target.closest<HTMLElement>(".find-widget [aria-label]") : null
    if (!control || !root.contains(control) || control.matches("input, textarea")) return false
    const label = control.getAttribute("aria-label")?.trim()
    if (!label) return false
    // The delegated application tooltip lives on document.body, outside editor clipping.
    control.dataset.title = label
    control.dataset.titleSide = "bottom"
    return true
  }
  const suppressClippedHover = (event: Event) => {
    if (annotate(event)) event.stopPropagation()
  }
  root.addEventListener("pointerover", annotate, true)
  root.addEventListener("focusin", annotate, true)
  // Only replace find-control mouse hovers; clicks, key bindings and editor hovers stay intact.
  root.addEventListener("mouseover", suppressClippedHover, true)
  instance.onDidDispose(() => {
    root.removeEventListener("pointerover", annotate, true)
    root.removeEventListener("focusin", annotate, true)
    root.removeEventListener("mouseover", suppressClippedHover, true)
  })
}
