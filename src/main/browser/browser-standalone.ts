import { BrowserWindow, nativeTheme, webContents, type WebContents } from "electron"
import { join } from "node:path"
import { registerSettings } from "../settings/settings"
import { registerDatabaseSync } from "../sync/database-sync"
import { registerVault } from "../vault/service"
import { assertDataClient } from "../database/data-domain"
import { secureBrowserGuests } from "./browser-security"
import { registerWindowKeyboardFocus } from "../window-keyboard-focus"
import { inheritBrowserPrivateSession, isPrivateBrowserSession } from "./browser-private"
import type { BrowserDetachRequest, StandaloneBrowserState } from "../../shared/browser-standalone"

const pending = new Set<WebContents>()
const windows = new Set<BrowserWindow>()

export function registerBrowserStandalone(host: WebContents) {
  host.ipc.handle("browser:detach-tab", async (event, request: BrowserDetachRequest) => {
    if (event.senderFrame !== host.mainFrame) throw new Error("无效的浏览器窗口")
    assertDataClient(host.id)
    if (pending.has(host)) throw new Error("正在移交标签页，请稍候")
    pending.add(host)
    try { await openStandaloneBrowser(host, request) }
    finally { pending.delete(host) }
  })
}

async function openStandaloneBrowser(source: WebContents, request: BrowserDetachRequest) {
  if (!request?.tab || typeof request.tab.id !== "string" || !request.tab.id || request.tab.id.length > 200 || typeof request.tab.url !== "string") throw new Error("标签页无效")
  const guest = request.guestId === undefined ? undefined : webContents.fromId(request.guestId)
  if (request.guestId !== undefined && (!guest || guest.isDestroyed() || guest.hostWebContents !== source)) throw new Error("标签页不属于当前窗口")
  if (!guest && request.tab.url) throw new Error("请等待当前网页就绪后重试")
  const url = guest?.getURL() || request.tab.url
  if (url && !/^(https?|file|chrome-extension):\/\//i.test(url) && url !== "about:blank") throw new Error("不支持移交此页面")
  const state: StandaloneBrowserState = { tab: {
    id: request.tab.id, url: url === "about:blank" ? "" : url,
    title: (guest?.getTitle() || request.tab.title || "新标签页").slice(0, 500),
    zoom: guest?.getZoomFactor() || 1,
    favicon: typeof request.tab.favicon === "string" ? request.tab.favicon : undefined,
    faviconColor: /^#[0-9a-f]{6}$/i.test(request.tab.faviconColor || "") ? request.tab.faviconColor : undefined
  } }
  const entries = guest?.navigationHistory.getAllEntries() ?? []
  const index = guest?.navigationHistory.getActiveIndex() ?? 0
  const privateSession = guest ? isPrivateBrowserSession(source, guest.session) : request.private === true
  const win = new BrowserWindow({
    width: 1200, height: 800, minWidth: 640, minHeight: 400, show: false,
    title: state.tab.title, autoHideMenuBar: true,
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#22272e" : "#ffffff",
    webPreferences: { preload: join(__dirname, "../preload/index.js"), webviewTag: true, sandbox: false, contextIsolation: true, nodeIntegration: false }
  })
  windows.add(win)
  registerWindowKeyboardFocus(win)
  win.once("closed", () => windows.delete(win))
  registerSettings(win.webContents, false)
  registerDatabaseSync(win.webContents)
  registerVault(win.webContents)
  secureBrowserGuests(win.webContents)
  // Initial navigation runs the private-session cleanup listener first, before we inherit ownership.
  if (privateSession) win.webContents.once("did-start-navigation", () => { state.privatePartition = inheritBrowserPrivateSession(source, win.webContents) })
  win.webContents.ipc.handle("app:window-fullscreen", () => win.isFullScreen())
  win.webContents.ipc.handle("app:appearance", (_event, dark: boolean) => { if (typeof dark === "boolean") win.setBackgroundColor(dark ? "#22272e" : "#ffffff") })
  const publishFullscreen = () => win.webContents.send("app:window-fullscreen-changed", win.isFullScreen())
  win.on("enter-full-screen", publishFullscreen)
  win.on("leave-full-screen", publishFullscreen)
  win.webContents.ipc.handle("browser:standalone-info", () => state)
  // Pin only this detached native window. Keep it separate from tab pinning and
  // app-wide settings so one browser window cannot change another window's level.
  win.webContents.ipc.handle("browser:window-pinned", (event) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw new Error("无效的浏览器窗口")
    return win.isAlwaysOnTop()
  })
  win.webContents.ipc.handle("browser:set-window-pinned", (event, pinned: boolean) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw new Error("无效的浏览器窗口")
    if (typeof pinned !== "boolean") throw new Error("无效的置顶状态")
    win.setAlwaysOnTop(pinned, "floating")
    return win.isAlwaysOnTop()
  })
  let ready!: () => void, fail!: (error: Error) => void
  const rendererReady = new Promise<void>((resolve) => { ready = resolve })
  const failed = new Promise<never>((_resolve, reject) => { fail = reject })
  if (entries.length > 1) win.webContents.once("will-attach-webview", (_event, _preferences, params) => {
    // History restoration is only supported on a fresh WebContents. Security validation
    // above has already checked the requested src; suppress Electron's initial load.
    params.src = ""
  })
  const pageReady = new Promise<void>((resolve, reject) => {
    if (!state.tab.url) { resolve(); return }
    win.webContents.once("did-attach-webview", (_event, next) => {
      const complete = () => { if (!next.isDestroyed()) next.setZoomFactor(state.tab.zoom); resolve() }
      if (entries.length > 1) void next.navigationHistory.restore({ entries, index }).then(complete, reject)
      else next.once("dom-ready", complete)
      next.once("did-fail-load", (_event, code, description, _url, mainFrame) => { if (mainFrame && code !== -3) reject(new Error(description)) })
    })
  })
  win.webContents.ipc.handle("browser:standalone-ready", () => ready())
  const closed = () => fail(new Error("独立窗口已关闭，原标签页已保留"))
  win.once("closed", closed)
  const sourceClosed = () => { if (!win.isDestroyed()) win.destroy() }
  source.once("destroyed", sourceClosed)
  const timeout = setTimeout(() => fail(new Error("独立窗口打开超时，原标签页已保留")), 30_000)
  try {
    const load = process.env.ELECTRON_RENDERER_URL
      ? win.loadURL(`${process.env.ELECTRON_RENDERER_URL.replace(/\/$/, "")}/?standaloneBrowser=1`)
      : win.loadFile(join(__dirname, "../renderer/index.html"), { query: { standaloneBrowser: "1" } })
    await Promise.race([Promise.all([load, rendererReady, pageReady]), failed])
    if (source.isDestroyed() || win.isDestroyed()) throw new Error("浏览器窗口已关闭")
    win.show(); win.focus()
  } catch (error) {
    if (!win.isDestroyed()) win.destroy()
    throw error
  } finally {
    clearTimeout(timeout)
    source.removeListener("destroyed", sourceClosed)
    win.removeListener("closed", closed)
  }
}
