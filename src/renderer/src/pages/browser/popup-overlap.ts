type Bounds = { left: number; right: number; top: number; bottom: number; width: number; height: number }

function visibleSurface(surface: HTMLElement) {
  if (surface.closest("[hidden], [inert]")) return false
  const style = getComputedStyle(surface)
  return style.display !== "none" && style.visibility !== "hidden" && style.pointerEvents !== "none" && style.opacity !== "0"
}

/** Bottom transit reserves the covered edge without freezing the exposed console. */
export function browserDevtoolsViewport(pane: Bounds): Bounds {
  const { left, right, top } = pane
  let { bottom } = pane
  for (const surface of document.querySelectorAll<HTMLElement>("[data-transit-container] [data-transit-surface]")) {
    if (!visibleSurface(surface)) continue
    const mode = surface.dataset.transitSurface
    if (mode !== "bottom") continue
    const rect = surface.getBoundingClientRect()
    // Include the resize grip, which extends a few pixels beyond the pane.
    const grip = surface.querySelector<HTMLElement>('[role="separator"]:not([hidden])')?.getBoundingClientRect()
    const edge = grip && grip.width > 0 && grip.height > 0 ? {
      left: Math.min(rect.left, grip.left), right: Math.max(rect.right, grip.right),
      top: Math.min(rect.top, grip.top), bottom: Math.max(rect.bottom, grip.bottom)
    } : rect
    if (!popupOverlapsPane({ ...edge, width: edge.right - edge.left, height: edge.bottom - edge.top }, { left, right, top, bottom, width: right - left, height: bottom - top })) continue
    if (rect.left <= left && rect.right >= right && rect.bottom >= bottom) bottom = Math.max(top, edge.top)
  }
  return { left, right, top, bottom, width: right - left, height: bottom - top }
}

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
      return popupOverlapsPane(surface.getBoundingClientRect(), pane) && visibleSurface(surface)
    })
  })
}

const popupSurfaceSelector = [
  '[data-browser-quick-controls-dismiss]',
  '[data-transit-container][data-state]',
  '[data-resource-layer-popup]',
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

/** Cache popup roots; sample frames only while surfaces are settling or animating. */
export function watchBrowserPopupOverlap(pane: () => Bounds, changed: (overlapping: boolean) => void, watchBounds = false) {
  let frame = 0, settling = 2, disposed = false
  let surfaces = browserPopupSurfaces()
  let dirty = false
  const animations = new Map<Element, number>()
  const overlaps = (rect: Bounds) => surfaces.some(popup => {
    if (!popup.isConnected) return false
    const targets = popup.hasAttribute("data-transit-container") ? popup.querySelectorAll<HTMLElement>(".transit-sheet") : [popup]
    return Array.from(targets).some(target => visibleSurface(target) && popupOverlapsPane(target.getBoundingClientRect(), rect))
  })
  let overlapping = overlaps(pane())
  const boundsKey = (rect: Bounds) => `${rect.left},${rect.top},${rect.width},${rect.height}`
  let previousBounds = boundsKey(pane())
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => schedule()) : undefined
  const check = () => {
    frame = 0
    if (dirty) {
      surfaces = browserPopupSurfaces()
      resize?.disconnect()
      surfaces.forEach(surface => resize?.observe(surface))
      dirty = false
    }
    const rect = pane(), next = overlaps(rect), key = boundsKey(rect)
    if (next !== overlapping || (watchBounds && key !== previousBounds)) { overlapping = next; changed(next) }
    previousBounds = key
    const now = performance.now()
    for (const [target, deadline] of animations) if (!target.isConnected || deadline < now) animations.delete(target)
    if (--settling > 0 || animations.size) frame = requestAnimationFrame(check)
  }
  function schedule() {
    if (disposed) return
    settling = 2
    if (!frame) frame = requestAnimationFrame(check)
  }
  const affectsPopup = (target: Node) => target instanceof Element && (
    surfaces.some(surface => surface === target || surface.contains(target) || target.contains(surface)) ||
    target.matches(popupSurfaceSelector) || Boolean(target.querySelector(popupSurfaceSelector))
  )
  const observer = new MutationObserver(records => {
    if (!records.some(record => (record.type === "attributes" ? affectsPopup(record.target) : surfaces.some(surface => surface.contains(record.target))) || [...record.addedNodes, ...record.removedNodes].some(affectsPopup))) return
    dirty = true
    schedule()
  })
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'data-visible', 'data-removed', 'class', 'style', 'hidden', 'inert'] })
  const started = (event: Event) => {
    if (event.target instanceof Element && affectsPopup(event.target)) {
      animations.set(event.target, performance.now() + 2000)
      schedule()
    }
  }
  const ended = (event: Event) => {
    if (!(event.target instanceof Element) || (!animations.has(event.target) && !affectsPopup(event.target))) return
    animations.delete(event.target)
    schedule()
  }
  for (const name of ['animationstart', 'transitionrun']) document.addEventListener(name, started, true)
  for (const name of ['animationend', 'animationcancel', 'transitionend', 'transitioncancel']) document.addEventListener(name, ended, true)
  window.addEventListener('resize', schedule)
  window.addEventListener('scroll', schedule, true)
  surfaces.forEach(surface => resize?.observe(surface))
  schedule()
  return () => {
    disposed = true; observer.disconnect(); resize?.disconnect(); cancelAnimationFrame(frame)
    for (const name of ['animationstart', 'transitionrun']) document.removeEventListener(name, started, true)
    for (const name of ['animationend', 'animationcancel', 'transitionend', 'transitioncancel']) document.removeEventListener(name, ended, true)
    window.removeEventListener('resize', schedule)
    window.removeEventListener('scroll', schedule, true)
  }
}
