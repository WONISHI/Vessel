type Bounds = { left: number; right: number; top: number; bottom: number; width: number; height: number }

/** Native views only need hiding when a DOM portal actually covers their bounds. */
export function popupOverlapsPane(rect: Bounds, pane: Bounds): boolean {
  return rect.width > 0 && rect.height > 0 && rect.left < pane.right && rect.right > pane.left && rect.top < pane.bottom && rect.bottom > pane.top
}

/** Hide native DevTools behind overlapping DOM portals, including address suggestions. */
export function browserPopupOverlapsPane(pane: Bounds): boolean {
  // Radix retains closed popups during their exit animation. Native DevTools
  // must stay hidden until those surfaces unmount, rather than at state change.
  return browserPopupSurfaces().some((popup) => {
    const surfaces = popup.hasAttribute("data-transit-container") ? popup.querySelectorAll<HTMLElement>(".transit-sheet") : [popup]
    return Array.from(surfaces).some(surface => {
      if (!popupOverlapsPane(surface.getBoundingClientRect(), pane) || surface.closest("[hidden], [inert]")) return false
      const style = getComputedStyle(surface)
      return style.display !== "none" && style.visibility !== "hidden" && style.pointerEvents !== "none" && style.opacity !== "0"
    })
  })
}

const popupSurfaceSelector = [
  '.history-completion',
  '.vessel-browser-more-popup[data-state]',
  '.vessel-browser-tabs-popup[data-state]',
  '.vessel-activity-tools-popup[data-state]',
  '.dev-actions-menu[data-state="open"]',
  '[role="dialog"][data-state="open"]',
  '[data-browser-sheet][data-state="closed"]',
  '.browser-devtools-settings[data-state="closed"]',
  '.vessel-date-popover[data-state="closed"]',
  '[data-calendar-dismiss-layer]',
  '[data-sonner-toast].vessel-browser-save-toast[data-visible="true"]:not([data-removed="true"])'
].join(', ')

function browserPopupSurfaces() {
  return Array.from(document.querySelectorAll<HTMLElement>(popupSurfaceSelector)).filter(popup => popup.dataset.activityDock !== "browser")
}

/** Popper positioning and CSS animation can move portals without DOM mutations. */
export function watchBrowserPopupOverlap(pane: () => Bounds, changed: (overlapping: boolean) => void) {
  let frame = 0
  let overlapping = browserPopupOverlapsPane(pane())
  const check = () => {
    frame = 0
    const next = browserPopupOverlapsPane(pane())
    if (next !== overlapping) { overlapping = next; changed(next) }
    if (browserPopupSurfaces().length) frame = requestAnimationFrame(check)
  }
  const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(check) })
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'data-visible', 'data-removed', 'class', 'style', 'hidden', 'inert'] })
  if (browserPopupSurfaces().length) frame = requestAnimationFrame(check)
  return () => { observer.disconnect(); cancelAnimationFrame(frame) }
}
