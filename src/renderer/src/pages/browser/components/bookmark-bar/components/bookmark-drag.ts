import type { DragEvent } from "react"

export const BOOKMARK_DRAG = "application/x-vessel-bookmark"
export const startBookmarkDrag = (event: DragEvent, url: string) => {
  event.dataTransfer.setData(BOOKMARK_DRAG, url)
  event.dataTransfer.setData("text/uri-list", url)
  event.dataTransfer.effectAllowed = "move"
}
/** During dragover only the types are readable, which is enough to know whether to accept the drop. */
export const hasBookmarkDrag = (event: DragEvent) => event.dataTransfer.types.includes(BOOKMARK_DRAG)
export const readBookmarkDrag = (event: DragEvent) => event.dataTransfer.getData(BOOKMARK_DRAG) || undefined

export const GROUP_DRAG = "application/x-vessel-bookmark-group"
export const startGroupDrag = (event: DragEvent, id: string) => {
  event.dataTransfer.setData(GROUP_DRAG, id)
  event.dataTransfer.effectAllowed = "move"
}
export const hasGroupDrag = (event: DragEvent) => event.dataTransfer.types.includes(GROUP_DRAG)
export const readGroupDrag = (event: DragEvent) => event.dataTransfer.getData(GROUP_DRAG) || undefined
