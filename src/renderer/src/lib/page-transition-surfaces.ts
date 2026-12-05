/** Native views must provide a DOM frame before View Transitions take snapshots. */
export type PageTransitionSurface = {
  prepare: (token: number) => Promise<void>
  finish: (token: number) => Promise<void>
}
const surfaces = new Set<PageTransitionSurface>()
let surfaceToken = 0
/** All users of native snapshots share the main process's monotonically increasing token. */
export function nextPageSurfaceToken() { return ++surfaceToken }
export function registerPageTransitionSurface(surface: PageTransitionSurface) {
  surfaces.add(surface)
  return () => { surfaces.delete(surface) }
}
export function pageTransitionSurfaces() { return [...surfaces] }
