import { useSyncExternalStore } from "react"
import { ACTIVITY_ITEMS } from "@/components/layout/activity-bar/constants"

export type ActivityId = typeof ACTIVITY_ITEMS[number]["id"] | "settings"
export type DockSide = "left" | "right" | "top" | "bottom" | "floating"
export interface ActivityDock { id: ActivityId; side: DockSide; width: number; height: number; x: number; y: number }
const key = "vessel-activity-docks-v1"
export const activityPath = (id: ActivityId) => id === "files" ? "/editor" : id === "postman" ? "/api-client" : `/${id}`
const locations = new Map<ActivityId, string>()
export function rememberActivityLocation(id: ActivityId, path: string) { locations.set(id, path) }
export const activityLocation = (id: ActivityId) => locations.get(id) ?? activityPath(id)
export const activityFromPath = (path: string): ActivityId | undefined => [...ACTIVITY_ITEMS.map(item => item.id), "settings" as const].find(id => path === activityPath(id) || path.startsWith(`${activityPath(id)}/`))
const validId = (id: unknown): id is ActivityId => id === "settings" || ACTIVITY_ITEMS.some(item => item.id === id)
let docks: ActivityDock[] = []
try {
  const saved: unknown = JSON.parse(localStorage.getItem(key) || "[]")
  if (Array.isArray(saved)) docks = saved.filter((value): value is ActivityDock => value && validId(value.id) && ["left", "right", "top", "bottom", "floating"].includes(value.side) && [value.width, value.height, value.x, value.y].every(Number.isFinite))
    .filter((value, index, all) => all.findIndex(other => other.id === value.id) === index && (value.side === "floating" || all.findIndex(other => other.side === value.side) === index))
} catch { /* Invalid saved layout starts without panels. */ }
let state = { docks, focused: undefined as ActivityId | undefined, dragging: undefined as ActivityId | undefined }
let mainActivity: ActivityId | undefined
const listeners = new Set<() => void>()
const publish = (patch: Partial<typeof state>) => {
  state = { ...state, ...patch }
  if (patch.docks) { try { localStorage.setItem(key, JSON.stringify(patch.docks)) } catch { /* A full store does not prevent docking. */ } }
  listeners.forEach(listener => listener())
}
export const getActivityDockState = () => state
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export function useActivityDocks() { return useSyncExternalStore(subscribe, getActivityDockState) }
export function useActivityFocus() { return useSyncExternalStore(subscribe, () => state.focused) }
export function useIsActivityDocked(id: ActivityId) { return useSyncExternalStore(subscribe, () => state.docks.some(dock => dock.id === id)) }
export function focusActivity(id?: ActivityId) {
  if (state.focused !== id) { publish({ focused: id }); window.dispatchEvent(new Event("vessel:file-menu-refresh")) }
}
export function setMainActivity(id?: ActivityId) { mainActivity = id; focusActivity(id) }
export function dragActivity(id?: ActivityId) { publish({ dragging: id }) }
export function dockActivity(id: ActivityId, side: DockSide, point = { x: 120, y: 100 }) {
  const previous = state.docks.find(dock => dock.id === id)
  const panel: ActivityDock = { id, side, width: previous?.width ?? Math.max(360, Math.min(900, window.innerWidth * .42)), height: previous?.height ?? Math.max(240, window.innerHeight * .42), ...point }
  publish({ docks: [...state.docks.filter(dock => dock.id !== id && (side === "floating" || dock.side !== side)), panel], focused: id, dragging: undefined })
}
export function closeActivityDock(id: ActivityId) { publish({ docks: state.docks.filter(dock => dock.id !== id), focused: state.focused === id ? mainActivity : state.focused }) }
export function resizeActivityDock(id: ActivityId, size: { width?: number; height?: number }) {
  publish({ docks: state.docks.map(dock => dock.id === id ? { ...dock, ...size } : dock) })
}
export function focusDockedActivity(id: ActivityId) {
  if (!state.docks.some(dock => dock.id === id)) return false
  focusActivity(id)
  document.querySelector<HTMLElement>(`[data-activity-dock="${id}"]`)?.focus()
  return true
}

export function dockSideAt(x: number, y: number, width: number, height: number, top = 36): DockSide {
  const distances = { left: x, right: width - x, top: y - top, bottom: height - y }
  const side = (Object.keys(distances) as (keyof typeof distances)[]).sort((a, b) => distances[a] - distances[b])[0]
  return distances[side] <= Math.min(120, Math.min(width, height - top) * .18) ? side : "floating"
}

export function dockLayout(panels: ActivityDock[], width: number, height: number, top = 36) {
  const extent = (side: DockSide, dimension: "width" | "height", max: number) => Math.max(0, Math.min(panels.find(panel => panel.side === side)?.[dimension] ?? 0, max))
  const fitPair = (first: number, second: number, limit: number) => {
    const scale = first + second > limit ? limit / (first + second) : 1
    return [first * scale, second * scale]
  }
  const [left, right] = fitPair(extent("left", "width", width * .8), extent("right", "width", width * .8), width * .8)
  const available = Math.max(0, height - top)
  const [upper, bottom] = fitPair(extent("top", "height", available * .8), extent("bottom", "height", available * .8), available * .8)
  return { insets: { left, right, top: upper, bottom }, rect(panel: ActivityDock) {
    if (panel.side === "top") return { left: 0, top, width, height: upper }
    if (panel.side === "bottom") return { left: 0, top: height - bottom, width, height: bottom }
    if (panel.side === "left" || panel.side === "right") return { left: panel.side === "left" ? 0 : width - right, top: top + upper, width: panel.side === "left" ? left : right, height: available - upper - bottom }
    const w = Math.min(Math.max(280, panel.width), width), h = Math.min(Math.max(180, panel.height), available)
    return { left: Math.max(0, Math.min(panel.x, width - w)), top: Math.max(top, Math.min(panel.y, height - h)), width: w, height: h }
  } }
}
