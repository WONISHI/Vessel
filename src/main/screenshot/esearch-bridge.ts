import { app, clipboard, dialog, nativeImage, screen, type BrowserWindow } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const MAX_IMAGE_BYTES = 100 * 1024 * 1024
const FORMATS = new Set(['png', 'jpg', 'webp', 'bmp'])
export function decodeCapture(data: unknown) {
  if (typeof data !== 'string' || !data.startsWith('data:image/png;base64,') || data.length > MAX_IMAGE_BYTES) throw new Error('截图数据无效')
  const image = nativeImage.createFromDataURL(data)
  if (image.isEmpty()) throw new Error('截图为空')
  return image
}

/** The eSearch renderer keeps Node disabled and uses only these scoped operations. */
export function registerESearchBridge(win: BrowserWindow, display: Electron.Display, capture: () => Promise<string>) {
  const ipc = win.webContents.ipc
  let capturing = false
  ipc.handle('shot:write-image', (_event, data: unknown) => clipboard.writeImage(decodeCapture(data)))
  ipc.handle('shot:ignore-mouse', (_event, ignore: unknown) => {
    if (typeof ignore !== 'boolean') throw new Error('鼠标状态无效')
    win.setIgnoreMouseEvents(ignore, { forward: true })
  })
  ipc.handle('shot:cursor', () => {
    const point = screen.getCursorScreenPoint()
    return { x: point.x - display.bounds.x, y: point.y - display.bounds.y }
  })
  ipc.handle('shot:capture', async () => {
    if (capturing || win.isDestroyed()) throw new Error('正在截取画面，请稍候')
    capturing = true
    try {
      // Remove the overlay from the compositor without changing the focused app.
      win.setOpacity(0)
      await new Promise(resolve => setTimeout(resolve, 80))
      if (win.isDestroyed()) throw new Error("截图已取消")
      return await capture()
    } finally {
      capturing = false
      if (!win.isDestroyed()) win.setOpacity(1)
    }
  })
  ipc.handle('shot:save-image', async (_event, bytes: unknown, format: unknown) => {
    if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES || typeof format !== 'string' || !FORMATS.has(format)) throw new Error('截图保存数据无效')
    win.setIgnoreMouseEvents(false)
    win.hide()
    let saved = false
    try {
      const result = await dialog.showSaveDialog({ defaultPath: join(app.getPath('pictures'), `Vessel-${Date.now()}.${format}`), filters: [{ name: format.toUpperCase(), extensions: [format] }] })
      if (result.canceled || !result.filePath) return false
      await writeFile(result.filePath, bytes)
      saved = true
      return true
    } finally {
      if (!saved && !win.isDestroyed()) { win.show(); win.focus() }
    }
  })
}
