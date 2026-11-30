import { expect, it } from 'vitest'
import { hasDevtoolsFrame } from '../../src/main/browser/devtools-frame'
it('rejects nonempty blank and transparent frames without rejecting painted console content', () => {
 const pixels = Buffer.alloc(24 * 24 * 4, 255)
 const image = { isEmpty: () => false, resize: () => ({ toBitmap: () => pixels }) }
 expect(hasDevtoolsFrame(image)).toBe(false)
 pixels.fill(0)
 expect(hasDevtoolsFrame(image)).toBe(false)
 pixels.fill(255)
 pixels.fill(0, 0, 3)
 expect(hasDevtoolsFrame(image)).toBe(true)
 expect(hasDevtoolsFrame({ ...image, isEmpty: () => true })).toBe(false)
})
