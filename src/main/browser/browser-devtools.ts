import { hasDevtoolsFrame } from "./devtools-frame"
import { enableBrowserElementInspection } from "./browser-devtools-inspect"
import { applyBrowserDevtoolsLanguage } from "./browser-devtools-language"
import type { BrowserDevtoolsLanguage } from "@vessel/type"
import { revealBrowserStyle } from "./browser-inspect-style"
import { bindBrowserDevtoolsWindow } from "./browser-devtools-window"
import { enableBrowserNodeScreenshots, registerBrowserNodeScreenshotSave } from "./browser-devtools-screenshot"
import { generalSettings, settingsEvents } from "@main/settings/settings"
import jakartaPath from "@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2?asset"
import { matchesShortcut } from "@vessel/utils"
import { BrowserWindow, WebContentsView, webContents, type WebContents } from "electron"
import { join } from "node:path"
import { readFileSync } from "node:fs"

/** 将指定 guest 的 DevTools 挂到宿主窗口指定的预留区域。 */
export function registerBrowserDevtools(host: WebContents) {
  let panel: WebContentsView | undefined
  let detachedWindow: BrowserWindow | undefined
  let detachedBounds: Electron.Rectangle | undefined
  let syncDetachedWindow: (() => void) | undefined
  let stopFollowing: (() => void) | undefined
  let stopScreenshotSetup: (() => void) | undefined
  let originalThrottling: boolean | undefined
  let inspected: WebContents | undefined
  let appearance = { font: "Menlo", size: 13 }
  let language: BrowserDevtoolsLanguage = "zh"
  let cssKey: string | undefined
  let controlState = ""

  let transitionToken: number | undefined
  let latestTransitionToken = 0
  let requestedVisible = false
  let lastSnapshot: { id: number; image: string } | undefined
  let lastSnapshotBounds = ""
  host.ipc.handle("browser:devtools-transition", async (event, token: number, preparing: boolean) => {
    if (event.senderFrame !== host.mainFrame || !Number.isSafeInteger(token) || token < 1 || typeof preparing !== "boolean") throw new Error("页面转场请求无效")
    if (!preparing) {
      if (transitionToken !== token) return
      transitionToken = undefined
      if (panel && !panel.webContents.isDestroyed()) panel.setVisible(requestedVisible)
      return
    }
    // Separate console windows keep their live content and native position.
    if (detachedWindow) return
    if (token < latestTransitionToken) return
    latestTransitionToken = token
    transitionToken = token
    if (!panel || detachedWindow || !inspected) return
    const capturedPanel = panel
    const id = inspected.id
    const visible = capturedPanel.getVisible()
    if (visible || !lastSnapshot || lastSnapshotBounds !== appliedBounds) {
      try {
        // A console first opened while its browser layer is behind the editor
        // may not have a retained frame yet. Capture it without raising it.
        const image = visible ? await capturedPanel.webContents.capturePage() : await capturedPanel.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
        if (hasDevtoolsFrame(image) && panel === capturedPanel && transitionToken === token) { lastSnapshot = { id, image: image.toDataURL() }; lastSnapshotBounds = appliedBounds }
      } catch (error) { console.error("控制台转场快照失败", error) }
    }
    if (panel !== capturedPanel || transitionToken !== token) return
    capturedPanel.setVisible(false)
    return lastSnapshot?.id === id ? lastSnapshot : undefined
  })

  let nextPreviewToken = 0
  let pendingPreviewToken: number | undefined
  const sendPreview = (snapshot: { id: number; image: string }) => {
    const token = ++nextPreviewToken
    pendingPreviewToken = token
    previewCapturePending = true
    host.send("browser:devtools-preview", { ...snapshot, token })
  }
  host.ipc.handle("browser:devtools-preview-ready", (event, token: number) => {
    if (event.senderFrame !== host.mainFrame || !Number.isSafeInteger(token) || token < 1) throw new Error("控制台预览请求无效")
    if (token !== pendingPreviewToken || !previewOccluded || previewBounds !== appliedBounds || transitionToken !== undefined || !panel || panel.webContents.isDestroyed()) return
    pendingPreviewToken = undefined
    previewCapturePending = false
    clearTimeout(previewHideTimer)
    panel.setVisible(false)
  })
  let previewRevision = 0
  let previewOccluded = false
  let previewBounds = ""
  let previewCapturePending = false
  let previewTimer: ReturnType<typeof setTimeout> | undefined
  let previewHideTimer: ReturnType<typeof setTimeout> | undefined
  let appliedKey = ""
  let appliedBounds = ""
  /** Applies appearance only when it really changed: re-injecting CSS / zoom on every layout sync blanks DevTools and collapses console objects. */
  const applyAppearance = async (force = false) => {
    const target = panel?.webContents
    if (!target || target.isDestroyed()) return
    const key = `${appearance.font}|${appearance.size}`
    if (!force && key === appliedKey && cssKey) return
    appliedKey = key
    target.setZoomFactor(appearance.size / 13)
    if (cssKey) await target.removeInsertedCSS(cssKey)
    const family = appearance.font === "system-ui" || appearance.font === "monospace" ? appearance.font : JSON.stringify(appearance.font)
    cssKey = await target.insertCSS(
      `@font-face { font-family: "Plus Jakarta Sans"; src: url(data:font/woff2;base64,${readFileSync(jakartaPath).toString("base64")}) format("woff2"); } :root, body { --monospace-font-family: ${family}, monospace !important; --source-code-font-family: ${family}, monospace !important; --default-font-family: ${family}, monospace !important; font-family: ${family}, monospace !important; }`
    )
  }

  /** Closes close. */
  const close = () => {
    lastSnapshot = undefined
    lastSnapshotBounds = ""
    requestedVisible = false
    previewRevision++
    pendingPreviewToken = undefined
    clearTimeout(previewTimer)
    clearTimeout(previewHideTimer)
    previewOccluded = false
    previewBounds = ""
    previewCapturePending = false
    if (inspected && !host.isDestroyed()) host.send("browser:devtools-preview", { id: inspected.id })
    stopScreenshotSetup?.()
    stopScreenshotSetup = undefined
    stopFollowing?.()
    stopFollowing = undefined
    syncDetachedWindow = undefined
    if (inspected && !inspected.isDestroyed()) {
      if (originalThrottling !== undefined) inspected.setBackgroundThrottling(originalThrottling)
      inspected.removeListener("destroyed", close)
      inspected.closeDevTools()
    }
    if (panel) {
      ;(detachedWindow || BrowserWindow.fromWebContents(host))?.contentView.removeChildView(panel)
      if (!panel.webContents.isDestroyed()) panel.webContents.close()
    }
    const detached = detachedWindow
    if (detached && !detached.isDestroyed()) detachedBounds = detached.getNormalBounds()
    detachedWindow = undefined
    if (detached && !detached.isDestroyed()) detached.destroy()
    controlState = ""
    cssKey = undefined
    appliedKey = ""
    appliedBounds = ""
    panel = undefined
    inspected = undefined
    originalThrottling = undefined
  }
  host.ipc.handle("browser:devtools", (_event, id: number | null, bounds?: Electron.Rectangle, options?: { font: string; size: number; language?: BrowserDevtoolsLanguage; detached?: boolean; hidden?: boolean; occluded?: boolean; pageTitle?: string; pageURL?: string; inspect?: { x: number; y: number; property?: string; targetKey?: string }; control?: { x: number; y: number; width: number; height: number; icon: string; color: string; background: string; border: string; shadow: string } }) => {
    if (id === null) {
      close()
      return
    }
    const guest = webContents.fromId(id)
    const window = BrowserWindow.fromWebContents(host)
    if (!guest || guest.hostWebContents !== host || !window) throw new Error("无法打开当前网页控制台")
    if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) throw new Error("控制台区域无效")
    const existingFrontend = inspected === guest ? panel?.webContents : undefined
    const appearanceChanged = options && (appearance.font !== options.font || appearance.size !== options.size)
    const languageChanged = options?.language !== undefined && options.language !== language
    if (options) {
      if (options.language !== undefined && options.language !== "zh" && options.language !== "en-US") throw new Error("控制台界面语言无效")
      if (!["Plus Jakarta Sans", "Menlo", "Consolas", "Courier New", "monospace", "system-ui"].includes(options.font) || ![11, 12, 13, 14, 16, 18, 20].includes(options.size)) throw new Error("控制台字体设置无效")
      appearance = { font: options.font, size: options.size }
      if (options.language) language = options.language
    }
    if (inspected !== guest || !panel) {
      close()
      inspected = guest
      panel = new WebContentsView({ webPreferences: { session: guest.session, preload: join(__dirname, "../preload/browser-devtools.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
      registerBrowserNodeScreenshotSave(panel.webContents, host, () => detachedWindow || BrowserWindow.fromWebContents(host) || undefined)
      panel.webContents.ipc.on("browser:devtools-control", (_event, delta?: { dx: number; dy: number }) => {
        if (delta && ![delta.dx, delta.dy].every(Number.isFinite)) return
        if (!host.isDestroyed() && panel?.getVisible() && !detachedWindow) host.send("browser:control", delta)
      })
      panel.webContents.on("did-finish-load", () => {
        panel?.webContents.send("browser:control-overlay", controlState ? JSON.parse(controlState) : undefined)
        // A fresh page has none of the injected CSS yet.
        cssKey = undefined
        void applyAppearance(true).catch(console.error)
        const frontend = panel?.webContents
        if (frontend) void applyBrowserDevtoolsLanguage(frontend, language).then(changed => {
          if (changed || frontend.isDestroyed()) return
          // Locale changes reload the frontend, so restore Vessel's inspection tools.
          void enableBrowserElementInspection(frontend).catch(console.error)
          void enableBrowserNodeScreenshots(frontend).catch(console.error)
        }).catch(console.error)
      })
      // F12 inside the DevTools panel itself toggles (closes) it through the same renderer path as the page/toolbar.
      const inspectedId = guest.id
      panel.webContents.on("before-input-event", (event, input) => {
        if (input.type !== "keyDown" || !matchesShortcut(input, "devtools")) return
        event.preventDefault()
        if (!input.isAutoRepeat && !host.isDestroyed()) host.send("browser:toggle-devtools", inspectedId)
      })
      window.contentView.addChildView(panel)
      const frontend = panel.webContents
      const prepareScreenshots = () => {
        void enableBrowserElementInspection(frontend).catch(console.error)
        void enableBrowserNodeScreenshots(frontend).catch(console.error)
      }
      const openResource = (event: Electron.Event, url: string) => {
        event.preventDefault()
        if (host.isDestroyed() || guest.isDestroyed()) return
        try {
          const resource = new URL(url)
          if (resource.protocol === "https:" || resource.protocol === "http:") host.send("browser:new-tab", resource.href, guest.id)
        } catch { /* Ignore invalid DevTools resource links. */ }
      }
      guest.on("devtools-opened", prepareScreenshots)
      guest.on("devtools-open-url", openResource)
      stopScreenshotSetup = () => {
        guest.removeListener("devtools-opened", prepareScreenshots)
        guest.removeListener("devtools-open-url", openResource)
      }
      guest.setDevToolsWebContents(panel.webContents)
      guest.openDevTools({ mode: "detach", activate: false })
      guest.once("destroyed", close)
    }
    // Move the existing DevTools view between windows without restarting its session.
    if (Boolean(detachedWindow) !== Boolean(options?.detached)) {
      appliedBounds = ""
      if (options?.detached) {
        window.contentView.removeChildView(panel)
        originalThrottling = guest.getBackgroundThrottling()
        guest.setBackgroundThrottling(false)
        detachedWindow = new BrowserWindow({ width: 1000, height: 600, ...detachedBounds, title: "网页控制台", show: false, fullscreen: false, fullscreenable: false, skipTaskbar: true, autoHideMenuBar: true, webPreferences: { sandbox: true, nodeIntegration: false, backgroundThrottling: false } })
        if (process.platform === "darwin") detachedWindow.setWindowButtonVisibility(false)
        detachedWindow.contentView.addChildView(panel)

        /** Resizes resize. */
        const resize = () => {
          if (detachedWindow && panel) {
            const [width, height] = detachedWindow.getContentSize()
            panel.setBounds({ x: 0, y: 0, width, height })
          }
        }
        detachedWindow.on("resize", resize)
        detachedWindow.on("close", (event) => {
          event.preventDefault()
          close()
          if (!host.isDestroyed()) host.send("browser:devtools-closed")
        })
        resize()
        const follower = bindBrowserDevtoolsWindow(window, detachedWindow, () => generalSettings().browserDevtoolsFollowWindow === true, () => !requestedVisible)
        syncDetachedWindow = follower.sync
        settingsEvents.on("changed", follower.sync)
        stopFollowing = () => {
          settingsEvents.removeListener("changed", follower.sync)
          follower.dispose()
        }
      } else {
        stopFollowing?.()
        stopFollowing = undefined
        syncDetachedWindow = undefined
        const detached = detachedWindow!
        detachedBounds = detached.getNormalBounds()
        detached.contentView.removeChildView(panel)
        detachedWindow = undefined
        window.contentView.addChildView(panel)
        detached.destroy()
        if (originalThrottling !== undefined) guest.setBackgroundThrottling(originalThrottling)
        originalThrottling = undefined
      }
    }
    if (appearanceChanged) void applyAppearance().catch(console.error)
    if (languageChanged && existingFrontend && !existingFrontend.isLoading()) void applyBrowserDevtoolsLanguage(existingFrontend, language).catch(console.error)
    // Size the surface before capturing, including when a portal already covers a newly opened console.
    if (!detachedWindow && (options?.hidden !== true || options?.occluded === true || (!appliedBounds && bounds.width > 0 && bounds.height > 0))) {
      const size = window.getContentBounds()
      const x = Math.max(0, Math.round(bounds.x)), y = Math.max(0, Math.round(bounds.y))
      const next = { x, y, width: Math.max(0, Math.min(Math.round(bounds.width), size.width - x)), height: Math.max(0, Math.min(Math.round(bounds.height), size.height - y)) }
      const nextKey = `${next.x},${next.y},${next.width},${next.height}`
      if (nextKey !== appliedBounds) {
        appliedBounds = nextKey
        panel.setBounds(next)
      }
    }
    // Keep DevTools alive (preserving its network log) while the browser page is hidden.
    requestedVisible = options?.hidden !== true
    const hidden = !requestedVisible || (transitionToken !== undefined && !detachedWindow)
    // Preserve the last console frame underneath DOM portals while its native view is hidden.
    const occluded = hidden && options?.occluded === true && !detachedWindow
    if (occluded !== previewOccluded || (occluded && previewBounds !== appliedBounds)) {
      previewOccluded = occluded
      previewBounds = appliedBounds
      const revision = ++previewRevision
      clearTimeout(previewTimer)
      clearTimeout(previewHideTimer)
      if (occluded) {
        const capturedPanel = panel
        const capturedBounds = appliedBounds
        // A pre-resize frame belongs to the previous dock geometry.
        if (lastSnapshotBounds !== capturedBounds || lastSnapshot?.id !== guest.id) lastSnapshot = undefined
        previewCapturePending = true
        pendingPreviewToken = undefined
        if (!host.isDestroyed()) {
          if (lastSnapshot) sendPreview(lastSnapshot)
          else {
            host.send("browser:devtools-preview", { id: guest.id, occluded: true })
            // A newly docked/previously hidden view needs a live paint before
            // Chromium can produce a usable replacement frame.
            if (transitionToken === undefined) capturedPanel.setVisible(true)
          }
        }
        const current = () => revision === previewRevision && capturedBounds === appliedBounds && !host.isDestroyed() && panel === capturedPanel && !capturedPanel.webContents.isDestroyed()
        // A white/slow capture or missing renderer acknowledgement must never
        // leave the native surface above an interactive menu indefinitely.
        previewHideTimer = setTimeout(() => {
          if (current() && previewOccluded && transitionToken === undefined) capturedPanel.setVisible(false)
        }, 160)
        previewHideTimer.unref()
        const capture = async () => {
          if (!current()) return
          try {
            // Keep hidden views rendering without raising them above the floating DOM window.
            const image = await capturedPanel.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
            const frameSize = image.getSize?.()
            const [, , width, height] = capturedBounds.split(',').map(Number)
            // Native captures can report physical pixels while view bounds are DIP.
            // Compare proportions, allowing small compositor/rounding differences.
            const matchesBounds = !frameSize || (width > 0 && height > 0 && frameSize.width > 0 && frameSize.height > 0 && Math.abs(frameSize.width * height - frameSize.height * width) <= 0.03 * frameSize.height * width)
            if (current() && hasDevtoolsFrame(image) && matchesBounds) {
              lastSnapshot = { id: guest.id, image: image.toDataURL() }
              lastSnapshotBounds = capturedBounds
              if (pendingPreviewToken === undefined) sendPreview(lastSnapshot)
            }
          } catch (error) { if (current()) console.error(error) }
          finally {
            if (current()) {
              // A valid image must be decoded and painted by the renderer before
              // the live native surface is removed. Empty frames keep it alive.
              previewCapturePending = pendingPreviewToken !== undefined || !lastSnapshot
              // Retry empty/loading frames and refresh the console underneath long-lived floating windows.
              previewTimer = setTimeout(() => void capture(), 250)
              previewTimer.unref()
            }
          }
        }
        void capture()
      } else {
        pendingPreviewToken = undefined
        previewCapturePending = false
        if (!host.isDestroyed()) host.send("browser:devtools-preview", { id: guest.id })
      }
    }
    // A preview or page transition can change the native view outside of layout sync.
    const waitingForPreview = occluded && previewCapturePending && transitionToken === undefined
    if (!waitingForPreview && panel.getVisible() !== !hidden) panel.setVisible(!hidden)
    const inspect = options?.inspect
    if (!hidden && inspect?.property && inspect.targetKey && /^[-a-zA-Z0-9_]{1,160}$/.test(inspect.property) && /^__vesselStyleTarget_[a-z0-9]{1,30}$/.test(inspect.targetKey)) {
      void revealBrowserStyle(panel.webContents, inspect.targetKey, inspect.property).catch(console.error)
    }
    if (!hidden && inspect && !inspect.targetKey && [inspect.x, inspect.y].every(Number.isFinite)) {
      guest.inspectElement(Math.max(0, Math.round(inspect.x)), Math.max(0, Math.round(inspect.y)))
    }
    if (detachedWindow) {
      if (controlState) {
        controlState = ""
        panel.webContents.send("browser:control-overlay", undefined)
      }
      detachedWindow.setTitle(`${options?.pageTitle || guest.getTitle() || "网页"} · ${options?.pageURL ?? guest.getURL()}`)
      syncDetachedWindow?.()
      return
    }
    if (options?.hidden === true) return
    const control = options?.control
    const factor = appearance.size / 13
    const overlay = control && [control.x, control.y, control.width, control.height].every(Number.isFinite)
      ? { ...control, x: control.x / factor, y: control.y / factor, width: control.width / factor, height: control.height / factor } : undefined
    const nextControl = JSON.stringify(overlay) || ""
    if (controlState !== nextControl || panel.webContents.isLoading()) {
      controlState = nextControl
      panel.webContents.send("browser:control-overlay", overlay)
    }
  })
  let catalog: WebContentsView | undefined
  let devices: Promise<import("@vessel/type").BrowserDevice[]> | undefined
  let devicesAt = 0
  host.once("destroyed", () => {
    if (catalog && !catalog.webContents.isDestroyed()) catalog.webContents.close()
    devices = undefined
  })
  const readDevices = (target: WebContents) => target.executeJavaScript(`(async () => {
    let module;
    try { module = await import('devtools://devtools/bundled/models/emulation/emulation.js') } catch { module = await import('devtools://devtools/bundled/panels/emulation/emulation.js') }
    const list = module.EmulatedDevices.EmulatedDevicesList.instance();
    return [...list.standard(), ...list.custom()].map(device => ({title: device.title, width: device.vertical.width, height: device.vertical.height, deviceScaleFactor: device.deviceScaleFactor, mobile: device.capabilities.includes('mobile'), userAgent: device.userAgent}));
  })()`)
  host.ipc.handle("browser:devices", () => {
    if (panel && !panel.webContents.isDestroyed()) return readDevices(panel.webContents)
    if (devices && Date.now() - devicesAt < 60_000) return devices
    // Cache the small plain device list, not an entire hidden DevTools renderer.
    devicesAt = Date.now()
    devices = (async () => {
      const view = new WebContentsView({ webPreferences: { partition: "persist:vessel-browser", sandbox: true, contextIsolation: true, nodeIntegration: false } })
      catalog = view
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        return await Promise.race([
          (async () => {
            await view.webContents.loadURL("devtools://devtools/bundled/inspector.html")
            return await readDevices(view.webContents)
          })(),
          new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("读取设备列表超时")), 15_000) })
        ])
      } finally {
        clearTimeout(timer)
        if (!view.webContents.isDestroyed()) view.webContents.close()
        if (catalog === view) catalog = undefined
      }
    })().catch((error) => { devices = undefined; throw error })
    return devices
  })
  host.once("destroyed", close)
}
