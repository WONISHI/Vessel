import { EventEmitter } from "node:events"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { WebContents } from "electron"

const mock = vi.hoisted(() => ({ windows: [] as any[], guests: new Map<number, any>(), ready: true, loadError: false, private: false, inherit: vi.fn(), settings: vi.fn() }))
vi.mock('@main/settings/settings', () => ({ registerSettings: mock.settings }))
vi.mock('@main/sync/database-sync', () => ({ registerDatabaseSync: vi.fn() }))
vi.mock('@main/vault/service', () => ({ registerVault: vi.fn() }))
vi.mock('@main/database/data-domain', () => ({ assertDataClient: vi.fn() }))
vi.mock('@main/browser/browser-security', () => ({ secureBrowserGuests: vi.fn() }))
vi.mock('@main/window-keyboard-focus', () => ({ registerWindowKeyboardFocus: vi.fn() }))
vi.mock('@main/browser/browser-private', () => ({ inheritBrowserPrivateSession: mock.inherit, isPrivateBrowserSession: () => mock.private }))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    nativeTheme: { shouldUseDarkColors: false }, webContents: { fromId: (id: number) => mock.guests.get(id) },
    BrowserWindow: class extends EventEmitter {
      destroyed = false
      nextAlreadyLoaded = false
      handlers = new Map<string, (...args: any[]) => any>()
      webContents = Object.assign(new EventEmitter(), { mainFrame: {}, ipc: { handle: (name: string, fn: (...args: any[]) => any) => this.handlers.set(name, fn) }, send: vi.fn() })
      next = Object.assign(new EventEmitter(), { navigationHistory: { restore: vi.fn(async () => { if (this.nextAlreadyLoaded) throw new Error('History must be restored before the first page load') }) }, isDestroyed: () => false, setZoomFactor: vi.fn() })
      constructor(readonly options: any) { super(); mock.windows.push(this) }
      show = vi.fn(); focus = vi.fn(); isFullScreen = () => false; setBackgroundColor = vi.fn()
      pinned = false
      isAlwaysOnTop = () => this.pinned
      setAlwaysOnTop = vi.fn((value: boolean) => { this.pinned = value })
      isDestroyed = () => this.destroyed
      destroy() { this.destroyed = true; this.emit('closed') }
      loadURL = vi.fn(async () => this.load())
      loadFile = vi.fn(async () => this.load())
      load() {
        if (mock.loadError) throw new Error('renderer unavailable')
        this.webContents.emit('did-start-navigation')
        const params = { src: 'https://current.test/' }
        this.webContents.emit('will-attach-webview', {}, {}, params)
        this.nextAlreadyLoaded = Boolean(params.src)
        this.webContents.emit('did-attach-webview', {}, this.next)
        this.next.emit('dom-ready')
        if (mock.ready) this.handlers.get('browser:standalone-ready')!()
      }
    }
  }
})
import { registerBrowserStandalone } from '@main/browser/browser-standalone'
import { registerWindowKeyboardFocus } from '@main/window-keyboard-focus'

function host() {
  const handlers = new Map<string, (...args: any[]) => any>()
  const source = Object.assign(new EventEmitter(), { id: 1, mainFrame: {}, isDestroyed: () => false, ipc: { handle: (name: string, fn: (...args: any[]) => any) => handlers.set(name, fn) } })
  registerBrowserStandalone(source as unknown as WebContents)
  const entries = [{ url: 'https://first.test/', title: 'First', pageState: 'serialized-state' }, { url: 'https://current.test/', title: 'Current' }, { url: 'https://next.test/', title: 'Next' }]
  mock.guests.set(10, { hostWebContents: source, isDestroyed: () => false, session: {}, getURL: () => 'https://current.test/', getTitle: () => 'Current live title', getZoomFactor: () => 1.25, navigationHistory: { getAllEntries: () => entries, getActiveIndex: () => 1 } })
  const request = { guestId: 10, tab: { id: 'current-tab', title: 'stale title', url: 'https://stale.test/', zoom: 1 } }
  return { source, request, entries, open: () => handlers.get('browser:detach-tab')!({ senderFrame: source.mainFrame }, request), handler: handlers.get('browser:detach-tab')! }
}
beforeEach(() => { mock.windows.length = 0; mock.guests.clear(); mock.ready = true; mock.loadError = false; mock.private = false; mock.inherit.mockReturnValue('vessel-private-shared') })
afterEach(() => { for (const win of mock.windows) if (!win.isDestroyed()) win.destroy(); vi.useRealTimers() })

it('restores the captured history and active index, shows one independent window, and leaves the source alive', async () => {
  const { open, source, entries } = host()
  await open()
  const win = mock.windows[0]
  expect(win.handlers.get('browser:standalone-info')!()).toEqual({ tab: { id: 'current-tab', url: 'https://current.test/', title: 'Current live title', zoom: 1.25 } })
  expect(win.next.navigationHistory.restore).toHaveBeenCalledExactlyOnceWith({ entries, index: 1 })
  expect(win.next.setZoomFactor).toHaveBeenCalledWith(1.25)
  expect(mock.settings).toHaveBeenCalledWith(win.webContents, false)
  expect(win.options.parent).toBeUndefined()
  expect(win.show).toHaveBeenCalledOnce()
  expect(registerWindowKeyboardFocus).toHaveBeenCalledWith(win)
  source.emit('destroyed')
  expect(win.isDestroyed()).toBe(false)
})
it('waits for renderer readiness and rejects duplicate requests during startup', async () => {
  mock.ready = false
  const { open } = host()
  const result = open()
  const win = mock.windows[0]
  expect(win.show).not.toHaveBeenCalled()
  await expect(open()).rejects.toThrow('正在移交')
  win.handlers.get('browser:standalone-ready')!()
  await result
  expect(win.show).toHaveBeenCalledOnce()
})
it('toggles the native floating level for only the requesting standalone window', async () => {
  const { open } = host()
  await open()
  await open()
  const [first, second] = mock.windows
  const event = { senderFrame: first.webContents.mainFrame }
  const get = first.handlers.get('browser:window-pinned')!
  const set = first.handlers.get('browser:set-window-pinned')!
  expect(get(event)).toBe(false)
  expect(set(event, true)).toBe(true)
  expect(first.setAlwaysOnTop).toHaveBeenLastCalledWith(true, 'floating')
  expect(second.isAlwaysOnTop()).toBe(false)
  expect(second.setAlwaysOnTop).not.toHaveBeenCalled()
  expect(get(event)).toBe(true)
  expect(set(event, false)).toBe(false)
  expect(first.setAlwaysOnTop).toHaveBeenLastCalledWith(false, 'floating')
  expect(() => get({ senderFrame: {} })).toThrow('无效的浏览器窗口')
  expect(() => set({ senderFrame: {} }, true)).toThrow('无效的浏览器窗口')
  expect(() => set(event, 'true')).toThrow('无效的置顶状态')
  expect(first.setAlwaysOnTop).toHaveBeenCalledTimes(2)
})
it('destroys a failed new window and allows retry without closing the source tab', async () => {
  mock.loadError = true
  const { open } = host()
  await expect(open()).rejects.toThrow('renderer unavailable')
  expect(mock.windows[0].isDestroyed()).toBe(true)
  mock.loadError = false
  await open()
  expect(mock.windows[1].show).toHaveBeenCalledOnce()
})
it('rejects guests owned by another window and subframe requests', async () => {
  const { open, handler, request } = host()
  mock.guests.get(10).hostWebContents = {}
  await expect(open()).rejects.toThrow('不属于当前窗口')
  await expect(handler({ senderFrame: {} }, request)).rejects.toThrow('无效')
  expect(mock.windows).toHaveLength(0)
})
it('inherits the original in-memory private partition before bootstrapping the new renderer', async () => {
  mock.private = true
  const { open, source } = host()
  await open()
  const win = mock.windows[0]
  expect(mock.inherit).toHaveBeenCalledWith(source, win.webContents)
  expect(win.handlers.get('browser:standalone-info')!().privatePartition).toBe('vessel-private-shared')
})

it('times out even for a blank tab if the new renderer never becomes ready', async () => {
  vi.useFakeTimers()
  mock.ready = false
  const { handler, source } = host()
  const outcome = handler({ senderFrame: source.mainFrame }, { tab: { id: 'blank', url: '', title: 'Blank', zoom: 1 } }).catch((error: Error) => error)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(await outcome).toEqual(new Error('独立窗口打开超时，原标签页已保留'))
  expect(mock.windows[0].isDestroyed()).toBe(true)
})

it('abandons startup if the source window is destroyed before the handoff finishes', async () => {
  mock.ready = false
  const { open, source } = host()
  const outcome = open().catch((error: Error) => error)
  source.emit('destroyed')
  expect(await outcome).toEqual(new Error('独立窗口已关闭，原标签页已保留'))
  expect(mock.windows[0].isDestroyed()).toBe(true)
})
