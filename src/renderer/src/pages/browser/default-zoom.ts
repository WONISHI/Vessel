let factor = 1
const listeners = new Set<(next: number, previous: number) => void>()
export const getBrowserDefaultZoom = () => factor
export function setBrowserDefaultZoom(value: number | undefined) {
  const next = typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 2 ? value : 1
  if (next === factor) return
  const previous = factor
  factor = next
  listeners.forEach(listener => listener(next, previous))
}
export function subscribeBrowserDefaultZoom(listener: (next: number, previous: number) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
