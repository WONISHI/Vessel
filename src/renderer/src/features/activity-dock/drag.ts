import type { DragEvent } from "react"
import { dragActivity, type ActivityId } from "./state"
export const ACTIVITY_DRAG_TYPE = "application/x-vessel-activity"
/** Shared HTML drag source for menu entries, rail buttons, and sheet title bars. */
export function activityDragProps(id: ActivityId, onEnd?: () => void) {
  return {
    draggable: true,
    onDragStart(event: DragEvent<HTMLElement>) {
      event.dataTransfer.setData(ACTIVITY_DRAG_TYPE, id)
      event.dataTransfer.effectAllowed = "move"
      dragActivity(id)
    },
    onDragEnd() { dragActivity(undefined); onEnd?.() }
  }
}
