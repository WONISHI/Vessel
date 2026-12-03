import { Slot } from "@radix-ui/react-slot"
import type { ReactElement } from "react"
import { activityDragProps } from "./drag"
import type { ActivityId } from "./state"

/** Share drag behavior without adding a wrapper around an activity entry or titlebar. */
export function ActivityDraggable({ id, onEnd, children }: { id: ActivityId; onEnd?: () => void; children: ReactElement }) {
  return <Slot {...activityDragProps(id, onEnd)}>{children}</Slot>
}
