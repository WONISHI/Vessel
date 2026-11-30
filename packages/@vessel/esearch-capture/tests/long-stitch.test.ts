import { expect, it } from 'vitest'
import { findOffset } from 'picture_match'
import { applyLongStep, LongStitcher } from '../upstream/lib/longStitch'

it('uses the real WASM matcher to join overlapping screen frames without duplicating the overlap', async () => {
 const width = 160, height = 240
 const pixels = new Uint8ClampedArray(width * 480 * 4)
 let seed = 1234567
 for (let index = 0; index < pixels.length; index += 4) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  pixels[index] = seed & 255; pixels[index + 1] = (seed >>> 8) & 255; pixels[index + 2] = (seed >>> 16) & 255; pixels[index + 3] = 255
 }
 const frame = (offset: number) => ({ width, height, data: pixels.slice(offset * width * 4, (offset + height) * width * 4) })
 const engine = new LongStitcher({ findOffset, margins: { top: 0, bottom: 0, left: 0, right: 0 }, padding: 0 })
 const first = frame(0), second = frame(80)
 let result = applyLongStep(null, await engine.addFrame(first), first)
 result = applyLongStep(result, await engine.addFrame(second), second)
 result = applyLongStep(result, await engine.addFrame(second, true), second)
 expect(result.bounds.width).toBe(width)
 expect(result.bounds.height).toBe(320)
 expect(result.data).toEqual(pixels.slice(0, width * 320 * 4))
})
