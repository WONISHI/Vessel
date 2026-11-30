import { Buffer } from 'buffer'
import { startCapture } from './bridge'
// bmp-js expects Buffer; this supplies browser bytes, without granting Node access.
globalThis.Buffer = Buffer
await import('./upstream/src/renderer/clip/clip_window')
await startCapture(globalThis.__vesselESearchData)
