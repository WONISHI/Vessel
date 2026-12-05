import { createContext, useCallback, useContext } from "react"
import { getActivityDockState, type ActivityId } from "./state"
export const ActivitySurfaceContext = createContext<ActivityId | undefined>(undefined)
export function useActivityShortcutGuard() {
  const id = useContext(ActivitySurfaceContext)
  return useCallback(() => !id || getActivityDockState().focused === id, [id])
}
