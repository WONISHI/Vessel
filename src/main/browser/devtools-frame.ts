/** Chromium can return a non-empty, correctly sized bitmap before DevTools paints. */
export function hasDevtoolsFrame(image: { isEmpty(): boolean; resize?: (size: { width: number; height: number }) => { toBitmap(): Buffer } }): boolean {
  if (image.isEmpty()) return false
  if (!image.resize) return true
  const pixels = image.resize({ width: 24, height: 24 }).toBitmap()
  let minimum = 255, maximum = 0, count = 0
  for (let offset = 0; offset + 3 < pixels.length; offset += 4) {
    if (!pixels[offset + 3]) continue
    count++
    const brightness = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
    minimum = Math.min(minimum, brightness)
    maximum = Math.max(maximum, brightness)
  }
  return count > 0 && maximum - minimum > 4
}
