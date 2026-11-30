import { afterEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
const state = vi.hoisted(() => ({ save: vi.fn(), write: vi.fn(), empty: false }))
vi.mock('electron', () => ({ app: { getPath: () => '/pictures' }, clipboard: { writeImage: state.write }, dialog: { showSaveDialog: state.save }, nativeImage: { createFromDataURL: () => ({ isEmpty: () => state.empty }) }, screen: { getCursorScreenPoint: () => ({ x: -80, y: 140 }) } }))
import { decodeCapture, registerESearchBridge } from '@main/screenshot/esearch-bridge'
const temps: string[] = []
afterEach(async () => { vi.clearAllMocks(); state.empty = false; for (const temp of temps.splice(0)) await rm(temp, { recursive: true, force: true }) })
function setup(capture = vi.fn(async () => 'frame')) {
 const handlers = new Map<string, (...args: any[]) => any>()
 const win = { webContents: { ipc: { handle: (name: string, fn: (...args: any[]) => any) => handlers.set(name, fn) } }, isDestroyed: () => false, setIgnoreMouseEvents: vi.fn(), setOpacity: vi.fn(), hide: vi.fn(), show: vi.fn(), focus: vi.fn() }
 registerESearchBridge(win as any, { bounds: { x: -100, y: 100 } } as any, capture)
 return { win, call: (name: string, ...args: unknown[]) => handlers.get(name)!({}, ...args), capture }
}
it('rejects invalid or empty capture data before it reaches the clipboard', () => {
 expect(() => decodeCapture('https://example.com/image.png')).toThrow('截图数据无效')
 state.empty = true
 expect(() => decodeCapture('data:image/png;base64,AA==')).toThrow('截图为空')
 const { call } = setup()
 expect(() => call('shot:write-image', 'file:///secret')).toThrow()
 expect(state.write).not.toHaveBeenCalled()
})
it('restores the overlay on capture failure and prevents overlapping capture requests', async () => {
 let reject!: (error: Error) => void
 const { call, win } = setup(vi.fn(() => new Promise<string>((_resolve, rejectFn) => { reject = rejectFn })))
 const pending = call('shot:capture')
 expect(win.setOpacity).toHaveBeenCalledWith(0)
 await expect(call('shot:capture')).rejects.toThrow('正在截取画面')
 await new Promise(resolve => setTimeout(resolve, 100))
 reject(new Error('capture failed'))
 await expect(pending).rejects.toThrow('capture failed')
 expect(win.setOpacity).toHaveBeenLastCalledWith(1)
})
it('uses monitor-local cursor coordinates and validates mouse passthrough', () => {
 const { call, win } = setup()
 expect(call('shot:cursor')).toEqual({ x: 20, y: 40 })
 call('shot:ignore-mouse', true)
 expect(win.setIgnoreMouseEvents).toHaveBeenCalledWith(true, { forward: true })
 expect(() => call('shot:ignore-mouse', 'yes')).toThrow()
})
it('returns to the editor when save is cancelled and writes only an explicitly selected destination', async () => {
 const { call, win } = setup()
 state.save.mockResolvedValueOnce({ canceled: true })
 expect(await call('shot:save-image', new Uint8Array([1, 2]), 'png')).toBe(false)
 expect(win.show).toHaveBeenCalledOnce()
 expect(win.focus).toHaveBeenCalledOnce()
 const temp = await mkdtemp(path.join(tmpdir(), 'vessel-esearch-save-')); temps.push(temp)
 const destination = path.join(temp, 'capture.png')
 state.save.mockResolvedValueOnce({ canceled: false, filePath: destination })
 expect(await call('shot:save-image', new Uint8Array([1, 2]), 'png')).toBe(true)
 expect([...await readFile(destination)]).toEqual([1, 2])
 await expect(call('shot:save-image', new Uint8Array([1]), '../../other')).rejects.toThrow()
})
