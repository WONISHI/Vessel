/** Host lifecycle adapter. All capture, editor, recorder and pin logic stays upstream. */
import * as electron from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
export * from 'electron'
/** Apply Vessel's compact screenshot size once; later user adjustments are retained. */
export function configureCaptureToolbar(store: { get(key: string): unknown; set(key: string, value: unknown): void }) {
  if (store.get('vesselHost.compactToolbarV1')) return
  if (store.get('工具栏.按钮大小') === 48) store.set('工具栏.按钮大小', 32)
  store.set('vesselHost.compactToolbarV1', true)
}

/** Read the actual compositor image from Vessel's authorized main process before any overlay is shown. */
export async function captureDesktopFrame(display: electron.Display): Promise<Buffer> {
  const width = Math.round(display.bounds.width * display.scaleFactor)
  const height = Math.round(display.bounds.height * display.scaleFactor)
  const sources = await electron.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } })
  const source = sources.find(item => item.display_id === String(display.id))
    ?? (sources.length === 1 && electron.screen.getAllDisplays().length === 1 ? sources[0] : undefined)
  if (!source || source.thumbnail.isEmpty()) throw new Error('无法读取当前屏幕的截图')
  const size = source.thumbnail.getSize()
  // Electron may return an aspect-preserving thumbnail slightly smaller than
  // requested. Keep eSearch's existing screen-to-pixel coordinates aligned.
  return (size.width === width && size.height === height
    ? source.thumbnail
    : source.thumbnail.resize({ width, height, quality: 'best' })).toPNG()
}
const windows = new Set<electron.BrowserWindow>()
const embeddedSettings = new Set<electron.WebContents>()
const shortcuts = new Set<string>()
const captureSession = electron.session.fromPartition('persist:vessel-esearch')
export const session = new Proxy(electron.session, {
  get(target, name) {
    if (name === 'defaultSession') return captureSession
    if (name === 'fromPartition') return (partition: string) => target.fromPartition(`persist:vessel-esearch:${partition.replace(/^persist:/, '')}`)
    const value = Reflect.get(target, name, target)
    return typeof value === 'function' ? value.bind(target) : value
  }
})
let userData = join(electron.app.getPath('userData'), 'esearch')
mkdirSync(userData, { recursive: true })
export function closeESearchWindows() { for (const window of windows) if (!window.isDestroyed()) window.destroy() }
export const BrowserWindow = new Proxy(electron.BrowserWindow, {
  construct(target, args) {
    const options = args[0] || {}
    const window = Reflect.construct(target, [{ ...options, webPreferences: { session: captureSession, ...(options.webPreferences?.nodeIntegration ? { preload: join(__dirname, 'preload.cjs') } : {}), ...options.webPreferences } }], target) as electron.BrowserWindow
    windows.add(window)
    window.once('closed', () => windows.delete(window))
    return window
  },
  get(target, property) {
    if (property === 'getAllWindows') return () => [...windows].filter(window => !window.isDestroyed())
    const value = Reflect.get(target, property, target)
    return typeof value === 'function' ? value.bind(target) : value
  }
})
export const WebContentsView = new Proxy(electron.WebContentsView, {
  construct(target, args) {
    const options = args[0] || {}
    return Reflect.construct(target, [{ ...options, webPreferences: { session: captureSession, ...(options.webPreferences?.nodeIntegration ? { preload: join(__dirname, 'preload.cjs') } : {}), ...options.webPreferences } }], target)
  }
})
/** Only the local settings renderer receives the upstream IPC privileges. */
export function createEmbeddedSettingsView(preferences: electron.WebPreferences) {
  const view = new WebContentsView({ webPreferences: preferences })
  embeddedSettings.add(view.webContents)
  view.webContents.once('destroyed', () => embeddedSettings.delete(view.webContents))
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  view.webContents.on('will-navigate', event => event.preventDefault())
  return view
}
const owned = (event: electron.IpcMainEvent | electron.IpcMainInvokeEvent) => {
  const window = electron.BrowserWindow.fromWebContents(event.sender)
  return (embeddedSettings.has(event.sender) || !!window && windows.has(window)) && event.senderFrame === event.sender.mainFrame && event.sender.getURL().startsWith('file:')
}
const readyRenderers = new WeakSet<electron.WebContents>()
const queuedMessages = new Map<electron.WebContents, { channel: string; key: string; data: unknown }[]>()
electron.ipcMain.on('vessel-esearch:renderer-ready', event => {
  if (!owned(event)) return
  readyRenderers.add(event.sender)
  for (const message of queuedMessages.get(event.sender) || []) event.sender.send(message.channel, message.key, message.data)
  queuedMessages.delete(event.sender)
})
export function sendToESearchRenderer(contents: electron.WebContents, channel: string, key: string, data: unknown) {
  if (readyRenderers.has(contents) || /^https?:/.test(contents.getURL())) { contents.send(channel, key, data); return }
  let queue = queuedMessages.get(contents)
  if (!queue) {
    queue = []
    queuedMessages.set(contents, queue)
    contents.once('destroyed', () => queuedMessages.delete(contents))
  }
  queue.push({ channel, key, data })
}
electron.ipcMain.on('vessel-esearch:is-owned-window', (event, id: number) => {
  event.returnValue = owned(event) && [...windows].some(window => !window.isDestroyed() && Number(window.getMediaSourceId().split(':')[1]) === id)
})
export const ipcMain = {
  on(channel: string, listener: (...args: any[]) => unknown) {
    electron.ipcMain.on(channel, (event, ...args) => {
      // Embedded content must never close, move or change the level of Vessel's window.
      const windowControl = channel === 'vessel-esearch:ipc' && /^window/.test(String(args[0]))
      if (owned(event) && !(embeddedSettings.has(event.sender) && windowControl)) return listener(event, ...args)
      event.returnValue = null
    })
  },
  handle(channel: string, listener: (...args: any[]) => unknown) {
    electron.ipcMain.handle(channel, (event, ...args) => { if (!owned(event)) throw new Error('Invalid eSearch IPC source'); return listener(event, ...args) })
  }
}
export const globalShortcut = {
  register(key: string, callback: () => void) { const ok = electron.globalShortcut.register(key, callback); if (ok) shortcuts.add(key); return ok },
  unregister(key: string) { if (shortcuts.delete(key)) electron.globalShortcut.unregister(key) },
  unregisterAll() { for (const key of shortcuts) electron.globalShortcut.unregister(key); shortcuts.clear() },
  isRegistered: (key: string) => shortcuts.has(key)
}
export const app = new Proxy(electron.app, {
  get(target, name) {
    if (name === 'getPath') return (path: Parameters<typeof target.getPath>[0]) => path === 'userData' ? userData : target.getPath(path)
    if (name === 'setPath') return (path: string, value: string) => { if (path === 'userData') { userData = value; mkdirSync(value, { recursive: true }) } }
    if (name === 'getVersion') return () => '15.8.0'
    if (name === 'name') return 'eSearch'
    if (name === 'getName') return () => 'eSearch'
    if (name === 'requestSingleInstanceLock') return () => true
    if (name === 'quit' || name === 'exit') return closeESearchWindows
    if (name === 'relaunch' || name === 'disableHardwareAcceleration') return () => {}
    if (name === 'on' || name === 'once') return (event: string, listener: (...args: any[]) => void) => { if (event !== 'second-instance') target[name](event, listener); return app }
    const value = Reflect.get(target, name, target)
    return typeof value === 'function' ? value.bind(target) : value
  }
})
// eSearch 15.8 uses Electron 44's asynchronous clipboard API. Preserve its API
// semantics on Vessel's Electron 39 without changing the upstream image tools.
export class ClipboardItem {
  readonly types: string[]
  constructor(private values: Record<string, Blob | string>) { this.types = Object.keys(values) }
  async getType(type: string) { const value = this.values[type]; return typeof value === 'string' ? new Blob([value], { type }) : value }
}
export const clipboard = new Proxy(electron.clipboard, {
  get(target, property) {
    if (property === 'selection') return { readText: async () => target.readText('selection') }
    if (property === 'read') return async () => {
      const values: Record<string, Blob | string> = {}
      const image = target.readImage()
      if (!image.isEmpty()) values['image/png'] = new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' })
      for (const format of target.availableFormats()) {
        if (!format.startsWith('image/')) values[format] = new Blob([new Uint8Array(target.readBuffer(format))], { type: format })
      }
      if (values['public.file-url']) values['text/uri-list'] = target.readBuffer('public.file-url').toString('utf8').replaceAll('\0', '')
      if (values['x-special/gnome-copied-files']) values['text/uri-list'] = target.readBuffer('x-special/gnome-copied-files').toString('utf8').split(/\r?\n/).filter(line => line.startsWith('file:')).join('\n')
      if (values.CF_HDROP) {
        const drop = target.readBuffer('CF_HDROP')
        if (drop.length >= 20) {
          const offset = drop.readUInt32LE(0)
          if (offset >= 20 && offset < drop.length) values['text/uri-list'] = drop.subarray(offset).toString(drop.readUInt32LE(16) ? 'utf16le' : 'utf8').split('\0').filter(Boolean).map(file => pathToFileURL(file).href).join('\n')
        }
      }
      const text = target.readText(); if (text) values['text/plain'] = text
      return Object.keys(values).length ? [new ClipboardItem(values)] : []
    }
    if (property === 'write') return async (items: ClipboardItem[]) => {
      const payloads = await Promise.all(items.flatMap(item => item.types.map(async type => ({ type, bytes: Buffer.from(await (await item.getType(type)).arrayBuffer()) }))))
      for (const payload of payloads) if (payload.type.startsWith('image/') && electron.nativeImage.createFromBuffer(payload.bytes).isEmpty()) throw new Error('图片剪贴板数据无效')
      target.clear()
      for (const { type, bytes } of payloads) {
        if (type.startsWith('image/')) target.writeImage(electron.nativeImage.createFromBuffer(bytes))
        else if (type === 'text/plain') target.writeText(bytes.toString())
        else if (type === 'text/uri-list') {
          const files = bytes.toString('utf8').split(/\r?\n/).filter(line => line.startsWith('file:')).map(value => fileURLToPath(value))
          if (process.platform === 'darwin' && files.length) target.writeBuffer('public.file-url', Buffer.from(pathToFileURL(files[0]).href))
          else if (process.platform === 'win32' && files.length) {
            const header = Buffer.alloc(20); header.writeUInt32LE(20, 0); header.writeUInt32LE(1, 16)
            target.writeBuffer('CF_HDROP', Buffer.concat([header, Buffer.from(files.join('\0') + '\0\0', 'utf16le')]))
          } else target.writeBuffer(type, bytes)
        } else target.writeBuffer(type, bytes)
      }
    }
    const value = Reflect.get(target, property, target)
    return typeof value === 'function' ? value.bind(target) : value
  }
})
