import { downloadFileStatuses } from "./download-file-status"
import { assertDataClient, onDataDomainChanged, readDomainBookmarks, runDataOperation } from "@main/database/data-domain"
import { readBookmarkIconPage, readBrowserFaviconData } from "./browser-favicon"
import { isPrivateBrowserSession } from "./browser-private"
import { readBrowserSource } from "./browser-source"
import { readBrowserFrames, registerFrameContextMenu } from "./browser-frames"
import { browserFilePreview } from "../../shared/browser-preview"
import { isSiteIcon } from "../../shared/site-icon"
import { browserImageAction } from "./browser-image-actions"
import { BrowserHistory } from "@main/browser/browser-history"
import { notifyBrowserFileSaved, registerBrowserDownloads } from "./browser-downloads"
import type { BrowserBookmark, BrowserDevice } from "@vessel/type"
import { app, BrowserWindow, dialog, session, shell, webContents, type WebContents } from "electron"
import { dirname, join } from "node:path"
import { copyWorkspaceFiles } from "../modules/files/clipboard-files"
import { access, stat } from "node:fs/promises"
import { fileURLToPath, pathToFileURL } from "node:url"
let history: BrowserHistory | undefined

/** Performs the store operation. */
function store() {
  if (!history) {
    history = new BrowserHistory(join(app.getPath("userData"), "browser-history.sqlite"))
    const timer = setInterval(() => { void historyOperation(value => value.prune()).catch(console.error) }, 3600000)
    timer.unref()
    app.once("will-quit", () => {
      clearInterval(timer)
      history?.close()
      history = undefined
    })
  }
  return history
}

function historyOperation<T>(action: (history: BrowserHistory) => T, readTables?: string[]) {
  const value = store()
  return runDataOperation(["browser-history.sqlite"], () => action(value), readTables ? { readTables: { "browser-history.sqlite": readTables } } : undefined)
}
/** Returns browser bookmarks. */
export function getBrowserBookmarks() {
  return readDomainBookmarks(() => store().getBookmarks())
}

/** Sets browser bookmarks. */
export function setBrowserBookmarks(items: BrowserBookmark[]) {
  return historyOperation(value => value.setBookmarks(items))
}

/** Registers browser tools. */
export function registerBrowserTools(host: WebContents) {
  const faviconRecorders = new WeakMap<WebContents, (page: string, favicon: string) => Promise<void> | undefined>()
  const handle = (channel: string, listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any) => host.ipc.handle(channel, (event, ...args) => { assertDataClient(event?.sender?.id); return listener(event, ...args) })
  void historyOperation(value => value.prune()).catch(console.error)
  registerBrowserDownloads(host, (path, name, size, source) => {
    void historyOperation(value => value.addDownload(path, name, size, source)).then(() => host.send("browser:downloads-updated")).catch(console.error)
  })
  handle("browser:downloads:list", async () => downloadFileStatuses(await historyOperation(value => value.listDownloads(), ["downloads"])))
  handle("browser:downloads:remove", async (_event, id: number) => {
    await historyOperation(value => value.removeDownload(id))
    host.send("browser:downloads-updated")
  })
  const downloadedFile = async (id: number) => {
    const entry = await historyOperation(value => value.getDownload(id), ["downloads"])
    if (!entry || !(await stat(entry.path).catch(() => undefined))?.isFile()) throw new Error("文件已移动或删除")
    return entry
  }
  handle("browser:downloads:preview", async (_event, id: number) => {
    const entry = await downloadedFile(id)
    if (!browserFilePreview(entry.name)) throw new Error("浏览器不支持预览此文件")
    return pathToFileURL(entry.path).href
  })
  handle("browser:downloads:reveal", async (_event, id: number) => {
    shell.showItemInFolder((await downloadedFile(id)).path)
  })
  handle("browser:downloads:copy", async (_event, url: string) => {
    const entries = await historyOperation(value => value.listDownloads(), ["downloads"])
    const entry = entries.find(file => pathToFileURL(file.path).href === url)
    if (!entry) throw new Error("下载记录不存在")
    const file = await downloadedFile(entry.id)
    await copyWorkspaceFiles(dirname(file.path), [file.path])
  })

  /** Performs the guest operation. */
  const guest = (id: number, allowTransit = false) => {
    const target = webContents.fromId(id)
    if (!target || target.hostWebContents !== host || (target.session !== session.fromPartition("persist:vessel-browser") && !isPrivateBrowserSession(host, target.session) && !(allowTransit && target.session === session.fromPartition("persist:vessel-transit")))) throw new Error("浏览器页面无效")
    return target
  }
  handle("browser:frames:list", (_event, id: number) => readBrowserFrames(guest(id)))
  handle("browser:page-action", async (_event, id: number, action: string) => {
    const target = guest(id)
    if (action === "copy-image" || action === "download-image") {
      await browserImageAction(host, target, action)
      return
    }
    if (action === "reveal") {
      const url = new URL(target.getURL())
      if (url.protocol !== "file:") throw new Error("当前网页不是本地资源")
      const path = fileURLToPath(url)
      await access(path).catch(() => { throw new Error("本地资源不存在或无法访问") })
      shell.showItemInFolder(path)
      return
    }
    if (action === "save") {
      const result = await dialog.showSaveDialog({ defaultPath: "page.html", filters: [{ name: "HTML 网页", extensions: ["html"] }] })
      if (!result.canceled && result.filePath && !target.isDestroyed()) {
        await target.savePage(result.filePath, "HTMLOnly")
        if (!isPrivateBrowserSession(host, target.session)) await notifyBrowserFileSaved(host, result.filePath, "save")
      }
      return
    }
    if (action === "source") return readBrowserSource(target)
    throw new Error("不支持的网页操作")
  })
  handle("browser:bookmarks:sync", async (_event, items: BrowserBookmark[], iconsOnly?: boolean) => {
    const valid = Array.isArray(items) ? items.filter(item => item && typeof item.url === "string" && /^https?:\/\//i.test(item.url)) : []
    const saved = await historyOperation(value => iconsOnly === true ? value.setBookmarkIcons(valid) : value.setBookmarks(valid))
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send("browser:bookmarks-updated", saved)
      }
    }
    return saved
  })
  handle("browser:bookmarks:get", () => getBrowserBookmarks())
  handle("browser:bookmarks:icon-page", (_event, url: string) => readBookmarkIconPage(session.fromPartition("persist:vessel-browser"), url))
  handle("browser:history:list", () => historyOperation(value => value.list()))
  handle("browser:history:delete", (_event, id: number | null) => historyOperation(value => value.delete(id)))
  handle("browser:history:favicon", (_event, id: number, page: string, favicon: string) => {
    const target = guest(id)
    if (!isSiteIcon(favicon) || !/^https?:\/\//i.test(page) || target.getURL() !== page) return undefined
    return faviconRecorders.get(target)?.(page, favicon)
  })
  handle(
    "browser:print",
    (_event, id: number) =>
      new Promise<void>((resolve, reject) =>
        guest(id).print({ silent: false, printBackground: true }, (success, reason) => {
          if (success || /cancel/i.test(reason)) resolve()
          else reject(new Error(reason))
        })
      )
  )
  // Fetch through the guest's own session, so cross-origin icons can be sampled
  // without weakening canvas/CORS restrictions or changing the page's policies.
  handle("browser:favicon-data", async (_event, id: number, url: string, options?: { fresh?: boolean }) => {
    const target = guest(id)
    if (typeof url !== "string" || url.length > 65536 || !/^(https?:\/\/|data:image\/)/i.test(url)) return
    return readBrowserFaviconData(host, target, url, isPrivateBrowserSession(host, target.session), options?.fresh === true)
  })
  const agents = new Map<number, string>()
  handle("browser:emulate", (_event, id: number, device: BrowserDevice | null) => {
    const target = guest(id, true)
    if (!device) {
      target.disableDeviceEmulation()
      if (agents.has(id)) target.setUserAgent(agents.get(id)!)
      agents.delete(id)
      return
    }
    if (
      ![device.width, device.height, device.deviceScaleFactor].every(Number.isFinite) ||
      device.width < 100 ||
      device.height < 100 ||
      device.width > 10000 ||
      device.height > 10000 ||
      device.deviceScaleFactor < 0.1 ||
      device.deviceScaleFactor > 10 ||
      typeof device.userAgent !== "string" ||
      device.userAgent.length > 2000
    )
      throw new Error("设备参数无效")
    if (!agents.has(id)) agents.set(id, target.getUserAgent())
    target.setUserAgent(device.userAgent || agents.get(id)!)
    target.enableDeviceEmulation({ screenPosition: device.mobile ? "mobile" : "desktop", screenSize: { width: device.width, height: device.height }, viewSize: { width: device.width, height: device.height }, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: device.deviceScaleFactor, scale: 1 })
  })
  host.on("did-attach-webview", (_event, view) => {
    if (view.session === session.fromPartition("persist:vessel-browser") || isPrivateBrowserSession(host, view.session)) registerFrameContextMenu(view)
    if (view.session !== session.fromPartition("persist:vessel-browser")) return
    type Navigation = { visit?: { id: number; url: string }; favicon?: string }
    let navigation: Navigation = {}
    const reset = () => { navigation = {}; clearTimeout(pending) }
    const stopDomain = onDataDomainChanged(reset)
    // Commit after navigation settles so redirects do not become separate visits.
    let pending: ReturnType<typeof setTimeout> | undefined

    /** Performs the record operation. */
    const record = () => {
      clearTimeout(pending)
      const current = navigation
      pending = setTimeout(() => {
        if (!view.isDestroyed()) {
          const url = view.getURL(), title = view.getTitle() || url
          void historyOperation(value => {
            if (current !== navigation) return
            const id = value.add(url, title)
            current.visit = id === undefined ? undefined : { id, url }
            if (id !== undefined && current.favicon) value.favicon(id, current.favicon, url)
          }).catch(console.error)
        }
      }, 500)
    }
    view.on("did-start-navigation", (_event, _url, inPlace, main) => { if (main && !inPlace) reset() })
    view.on("did-stop-loading", record)
    view.on("did-navigate-in-page", (_event, _url, main) => {
      if (main) record()
    })
    view.on("page-title-updated", (_event, title) => {
      const visit = navigation.visit
      if (visit?.url === view.getURL()) void historyOperation(value => value.title(visit.id, title)).catch(console.error)
    })
    faviconRecorders.set(view, (page, favicon) => {
      navigation.favicon = favicon
      const visit = navigation.visit
      if (visit?.url !== page) return undefined
      return historyOperation(value => value.favicon(visit.id, favicon, page))
    })
    view.once("destroyed", () => {
      clearTimeout(pending)
      stopDomain()
      faviconRecorders.delete(view)
      agents.delete(view.id)
    })
  })
}
