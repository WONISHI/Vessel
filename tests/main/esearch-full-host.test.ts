import { expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({ windows: [] as any[], handlers: new Map<string, (...args: any[]) => any>(), userData: '/tmp/vessel-esearch-host-test', paths: vi.fn(), quit: vi.fn(), unregister: vi.fn(), write: vi.fn(), clipboardText: 'fixture text', getSources: vi.fn() }))
vi.mock('electron', () => {
  class Window {
    closed = false
    webContents: any
    constructor(public options: any) { this.webContents = { mainFrame: {}, getURL: () => 'file:///capture.html', owner: this, send: vi.fn(), once: vi.fn(), on: vi.fn(), setWindowOpenHandler: vi.fn() }; mock.windows.push(this) }
    getMediaSourceId() { return 'window:42:0' }
    once() { /* No native event loop in this fixture. */ }
    isDestroyed() { return this.closed }
    destroy() { this.closed = true }
    static fromWebContents(contents: any) { return contents.owner }
  }
  return { BrowserWindow: Window, WebContentsView: Window,
    desktopCapturer: { getSources: mock.getSources },
    app: { getPath: () => mock.userData, setPath: mock.paths, quit: mock.quit },
    session: { fromPartition: (partition: string) => ({ partition }) },
    ipcMain: { on: (channel: string, listener: any) => mock.handlers.set(channel, listener), handle: (channel: string, listener: any) => mock.handlers.set(channel, listener) },
    globalShortcut: { register: () => true, unregister: mock.unregister },
    clipboard: { readImage: () => ({ isEmpty: () => true }), availableFormats: () => [], readText: () => mock.clipboardText, clear: vi.fn(), writeText: mock.write },
    nativeImage: {}
  }
})
import { app, BrowserWindow, ipcMain, globalShortcut, clipboard, ClipboardItem, sendToESearchRenderer, configureCaptureToolbar, captureDesktopFrame, createEmbeddedSettingsView } from '../../packages/@vessel/esearch-full/electron-host'

it('captures the selected display in physical pixels even when desktop sources are out of order', async () => {
  const png = Buffer.from('selected desktop')
  const resize = vi.fn(() => ({ toPNG: () => png }))
  mock.getSources.mockResolvedValue([
    { display_id: '1', thumbnail: { toPNG: () => Buffer.from('incorrect display') } },
    { display_id: '2', thumbnail: { isEmpty: () => false, getSize: () => ({ width: 2878, height: 1798 }), resize } }
  ])
  const display = { id: 2, bounds: { x: -1440, y: 100, width: 1440, height: 900 }, scaleFactor: 2 } as Electron.Display
  expect(await captureDesktopFrame(display)).toBe(png)
  expect(mock.getSources).toHaveBeenCalledWith({ types: ['screen'], thumbnailSize: { width: 2880, height: 1800 } })
  expect(resize).toHaveBeenCalledWith({ width: 2880, height: 1800, quality: 'best' })
})
it('shrinks the original toolbar once and preserves subsequent custom sizes', () => {
  const data = new Map<string, unknown>([['工具栏.按钮大小', 48]])
  const store = { get: (key: string) => data.get(key), set: (key: string, value: unknown) => { data.set(key, value) } }
  configureCaptureToolbar(store)
  expect(data.get('工具栏.按钮大小')).toBe(32)
  data.set('工具栏.按钮大小', 48)
  configureCaptureToolbar(store)
  expect(data.get('工具栏.按钮大小')).toBe(48)
  data.delete('vesselHost.compactToolbarV1')
  data.set('工具栏.按钮大小', 36)
  configureCaptureToolbar(store)
  expect(data.get('工具栏.按钮大小')).toBe(36)
})
it('isolates data paths, sessions, lifecycle and shortcut cleanup from Vessel', () => {
  expect(app.getPath('userData')).toBe('/tmp/vessel-esearch-host-test/esearch')
  expect(app.getVersion()).toBe('15.8.0')
  const window = new BrowserWindow({ webPreferences: { nodeIntegration: true } })
  expect(mock.windows.at(-1).options.webPreferences.session).toEqual({ partition: 'persist:vessel-esearch' })
  globalShortcut.register('Alt+Z', () => {})
  globalShortcut.unregisterAll()
  expect(mock.unregister).toHaveBeenCalledExactlyOnceWith('Alt+Z')
  app.quit()
  expect(window.isDestroyed()).toBe(true)
  expect(mock.quit).not.toHaveBeenCalled()
  expect(mock.paths).not.toHaveBeenCalled()
})
it('permits IPC only from the owning local top frame', () => {
  const window = new BrowserWindow()
  const listener = vi.fn(() => 'allowed')
  ipcMain.handle('test-esearch', listener)
  const handler = mock.handlers.get('test-esearch')!
  expect(handler({ sender: window.webContents, senderFrame: window.webContents.mainFrame })).toBe('allowed')
  expect(() => handler({ sender: window.webContents, senderFrame: {} })).toThrow('Invalid')
  const foreign = { owner: {}, mainFrame: {}, getURL: () => 'file:///host.html' }
  expect(() => handler({ sender: foreign, senderFrame: foreign.mainFrame })).toThrow('Invalid')
  window.webContents.getURL = () => 'https://example.test'
  expect(() => handler({ sender: window.webContents, senderFrame: window.webContents.mainFrame })).toThrow('Invalid')
})
it('adapts the upstream asynchronous clipboard without changing text payloads', async () => {
  const items = await (clipboard as any).read() as ClipboardItem[]
  expect(items[0].types).toEqual(['text/plain'])
  expect(await (await items[0].getType('text/plain')).text()).toBe('fixture text')
  await (clipboard.write as any)([new ClipboardItem({ 'text/plain': 'copied' })])
  expect(mock.write).toHaveBeenCalledWith('copied')
})

it('holds initialization messages until the owning renderer has registered its handlers', () => {
  const window = new BrowserWindow()
  sendToESearchRenderer(window.webContents, 'channel', 'initial-data', ['fixture'])
  expect(window.webContents.send).not.toHaveBeenCalled()
  const ready = mock.handlers.get('vessel-esearch:renderer-ready')!
  ready({ sender: window.webContents, senderFrame: {} })
  expect(window.webContents.send).not.toHaveBeenCalled()
  ready({ sender: window.webContents, senderFrame: window.webContents.mainFrame })
  expect(window.webContents.send).toHaveBeenCalledExactlyOnceWith('channel', 'initial-data', ['fixture'])
  sendToESearchRenderer(window.webContents, 'channel', 'next', [])
  expect(window.webContents.send).toHaveBeenLastCalledWith('channel', 'next', [])
})

it('excludes only module windows from auto selection, keeping Vessel windows selectable', () => {
  const window = new BrowserWindow()
  const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame, returnValue: undefined }
  const query = mock.handlers.get('vessel-esearch:is-owned-window')!
  query(event, 42); expect(event.returnValue).toBe(true)
  query(event, 123); expect(event.returnValue).toBe(false)
})

it('allows the embedded local settings store without granting control over the host window', () => {
  const view = createEmbeddedSettingsView({ nodeIntegration: true, contextIsolation: false })
  const listener = vi.fn(() => 'allowed')
  ipcMain.on('vessel-esearch:ipc', listener)
  const handler = mock.handlers.get('vessel-esearch:ipc')!
  const event = { sender: view.webContents, senderFrame: view.webContents.mainFrame, returnValue: undefined }
  handler(event, 'getDefaultSetting', [])
  expect(listener).toHaveBeenCalledOnce()
  handler(event, 'windowClose', [])
  expect(listener).toHaveBeenCalledOnce()
  expect(event.returnValue).toBeNull()
  ipcMain.handle('embedded-store-test', listener)
  const store = mock.handlers.get('embedded-store-test')!
  expect(store(event)).toBe('allowed')
  expect(() => store({ ...event, senderFrame: {} })).toThrow('Invalid')
  expect(view.webContents.setWindowOpenHandler).toHaveBeenCalledOnce()
})
