export const FILE_DRAG_DISTANCE = 12

/** Native dragstart can fire after a few pixels. Do not cancel it (that aborts the
 * whole gesture); wait for deliberate movement before accepting drops/auto-scroll.
 * Latch activation so a real drag can return towards its origin without being cancelled.
 */
export function createFileDragIntent() {
  let gesture: { path: string; x: number; y: number; started: boolean; active: boolean } | undefined
  return {
    press(path: string, x: number, y: number) { gesture = { path, x, y, started: false, active: false } },
    start(path: string, x: number, y: number) {
      if (!gesture || gesture.path !== path) gesture = { path, x, y, started: false, active: false }
      gesture.started = true
    },
    accept(x: number, y: number) {
      // Incoming drags from another tree/window have no local pointer origin to measure.
      if (!gesture?.started) return true
      if (Math.hypot(x - gesture.x, y - gesture.y) >= FILE_DRAG_DISTANCE) gesture.active = true
      return gesture.active
    },
    reset() { gesture = undefined }
  }
}

const normalize = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "") || "/"
/** No-op drops must not open a move confirmation. Reject a whole selection if its
 * destination is itself/its descendant; otherwise omit entries already in that folder.
 */
export function filesToMove(paths: string[], destination: string) {
  const target = normalize(destination)
  const unique = [...new Set(paths)]
  if (unique.some(path => target === normalize(path) || target.startsWith(`${normalize(path)}/`))) return []
  return unique.filter(path => normalize(path.replace(/[\\/][^\\/]+$/, "")) !== target)
}
