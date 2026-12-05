import { useSyncExternalStore, type DragEvent } from "react"
import { focusActivity } from "@/features/activity-dock/state"
import { nextPageSurfaceToken, pageTransitionSurfaces } from "@/lib/page-transition-surfaces"

export type ResourceLayer = "resources" | "browser"
export type ContentBounds = { left: number; top: number; width: number; height: number }
export type LayerMotion = { id: number; from: ResourceLayer; to: ResourceLayer; raised: boolean }
export const LAYER_MOTION_DURATION = 300
export const LAYER_RAISE_DELAY = 120
export const LAYER_PREPARE_TIMEOUT = 120
const dragType = "application/x-vessel-resource-browser"
const initial = { attached: false, front: "resources" as ResourceLayer, dragging: false, dragPointer: null as { x: number; y: number } | null, host: null as HTMLElement | null, bounds: null as ContentBounds | null, motion: null as LayerMotion | null }
let state = initial
type MotionRun = { id: number; release: () => void; timers: ReturnType<typeof setTimeout>[] }
let running: MotionRun | undefined
let queued: ResourceLayer | undefined
let revealOnMount = false
const listeners = new Set<() => void>()
function update(patch: Partial<typeof state>) {
  if (Object.entries(patch).every(([key, value]) => state[key as keyof typeof state] === value)) return
  state = { ...state, ...patch }
  listeners.forEach(listener => listener())
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const getResourceBrowser = () => state
export const useResourceBrowser = () => useSyncExternalStore(subscribe, getResourceBrowser)
function cancelMotion() {
  queued = undefined
  if (!running) return
  const run = running
  running = undefined
  run.timers.forEach(clearTimeout)
  run.release()
  update({ motion: null })
}
export function setResourceContent(host: HTMLElement | null, bounds: ContentBounds | null) {
  const sameBounds = state.bounds === bounds || (state.bounds && bounds && Object.keys(bounds).every(key => state.bounds![key as keyof ContentBounds] === bounds[key as keyof ContentBounds]))
  if (state.host === host && sameBounds) return
  cancelMotion()
  update({ host, bounds })
  if (host && state.attached) {
    focusActivity(state.front)
    if (revealOnMount) { revealOnMount = false; showResourceLayer("browser") }
  }
}
/** Browser navigation returns to its embedded owner, even before that host mounts. */
export function revealResourceBrowser() {
  if (!state.attached) return false
  if (state.host) showResourceLayer("browser")
  else revealOnMount = true
  return true
}
export function finishBrowserDrag() { update({ dragging: false, dragPointer: null }) }
export function beginBrowserDrag(point: { x: number; y: number } | null = null) {
  if (!state.host || !state.bounds) return false
  update({ dragging: true, dragPointer: point })
  return true
}
export function finishResourceLayerMotion(id: number) {
  if (running?.id !== id || state.motion?.id !== id) return
  const next = queued
  cancelMotion()
  if (state.host && state.attached) {
    focusActivity(state.front)
    if (next && next !== state.front) showResourceLayer(next)
  }
}
export function showResourceLayer(front: ResourceLayer) {
  if (!state.attached || !state.host) return
  if (running) { queued = front; return }
  if (front === state.front) { focusActivity(front); return }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    update({ front })
    focusActivity(front)
    return
  }
  const from = state.front
  const id = nextPageSurfaceToken()
  const surfaces = pageTransitionSurfaces()
  const run: MotionRun = { id, timers: [], release: () => { for (const surface of surfaces) void surface.finish(id).catch(console.error) } }
  running = run
  const start = () => {
    if (running !== run) return
    update({ front, motion: { id, from, to: front, raised: false } })
    focusActivity(undefined)
    run.timers.push(setTimeout(() => {
      if (running === run && state.motion?.id === id) update({ motion: { ...state.motion, raised: true } })
    }, LAYER_RAISE_DELAY))
    // animationend is authoritative; the timer covers hidden windows and interrupted CSS.
    run.timers.push(setTimeout(() => finishResourceLayerMotion(id), LAYER_MOTION_DURATION + 80))
  }
  if (!surfaces.length) { start(); return }
  // Only native console previews are borrowed here; no route or View Transition runs.
  // Bound preparation so an unavailable native frame cannot stall a layer switch.
  const timeout = new Promise<void>(resolve => run.timers.push(setTimeout(resolve, LAYER_PREPARE_TIMEOUT)))
  void Promise.race([Promise.all(surfaces.map(surface => surface.prepare(id).catch(console.error))), timeout]).then(start)
}
export function attachResourceBrowser() {
  if (!state.host) return
  cancelMotion()
  revealOnMount = false
  update({ attached: true, front: "browser", dragging: false, dragPointer: null })
  focusActivity("browser")
  window.dispatchEvent(new Event("vessel:resource-browser-attached"))
}
export function detachResourceBrowser() {
  cancelMotion()
  revealOnMount = false
  update({ attached: false, front: "resources", dragging: false, dragPointer: null })
  focusActivity("resources")
}
/** Only the browser entry in the project library supports this scoped drop. */
export function resourceBrowserDragProps(enabled: boolean) {
  return enabled ? {
    draggable: true,
    onDragStart(event: DragEvent<HTMLElement>) {
      event.dataTransfer.setData(dragType, "browser")
      event.dataTransfer.effectAllowed = "copy"
      update({ dragging: true, dragPointer: null })
    },
    onDragEnd: finishBrowserDrag,
    "data-title": "拖到项目内容区叠放浏览器"
  } : {}
}
export function isResourceBrowserDrag(event: DragEvent) {
  return state.dragging && Array.from(event.dataTransfer.types).includes(dragType)
}
