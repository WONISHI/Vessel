import { useSyncExternalStore } from "react"
import { ACTIVITY_ITEMS } from "@/components/layout/activity-bar/constants"

export type ActivityId = typeof ACTIVITY_ITEMS[number]["id"] | "settings"
export const activityPath = (id: ActivityId) => id === "files" ? "/editor" : id === "postman" ? "/api-client" : `/${id}`
export const activityFromPath = (path: string): ActivityId | undefined => [...ACTIVITY_ITEMS.map(item => item.id), "settings" as const].find(id => path === activityPath(id) || path.startsWith(`${activityPath(id)}/`))

// Keep focus ownership for cached activities; activity docking has been removed.
let state = { focused: undefined as ActivityId | undefined }
const listeners = new Set<() => void>()
export const getActivityDockState = () => state
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export function useActivityFocus() { return useSyncExternalStore(subscribe, () => state.focused) }
export function focusActivity(id?: ActivityId) {
  if (state.focused === id) return
  state = { focused: id }
  listeners.forEach(listener => listener())
  window.dispatchEvent(new Event("vessel:file-menu-refresh"))
}
export function setMainActivity(id?: ActivityId) { focusActivity(id) }
