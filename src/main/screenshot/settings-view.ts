import { BrowserWindow, type Rectangle, type WebContents, type WebContentsView } from 'electron'
import { createFullESearchSettingsView } from './esearch-full'

/** Mount the complete eSearch settings in Vessel's settings content area. */
export function registerScreenshotSettings(host: WebContents) {
  let panel: WebContentsView | undefined
  let loading: Promise<WebContentsView> | undefined
  let revision = 0
  let requested: Rectangle | null = null
  const dispose = () => {
    revision++
    requested = null
    if (!panel) return
    const window = BrowserWindow.fromWebContents(host)
    if (window && !window.isDestroyed()) window.contentView.removeChildView(panel)
    if (!panel.webContents.isDestroyed()) panel.webContents.close()
    panel = undefined
  }
  host.once('destroyed', dispose)
  host.ipc.handle('open-screenshot-settings', async (event, bounds: Rectangle | null) => {
    if (event.senderFrame !== host.mainFrame) throw new Error('截图设置来源无效')
    if (bounds === null) { dispose(); return }
    if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width < 0 || bounds.height < 0) throw new Error('截图设置区域无效')
    const request = ++revision
    requested = bounds
    const window = BrowserWindow.fromWebContents(host)
    if (!window || host.isDestroyed()) return
    if (!panel) {
      const pending = loading ??= createFullESearchSettingsView()
      let view: WebContentsView
      try { view = await pending }
      finally { if (loading === pending) loading = undefined }
      if (request !== revision || host.isDestroyed() || window.isDestroyed()) {
        // A newer geometry update may still be awaiting this same view.
        if ((!requested || host.isDestroyed() || window.isDestroyed()) && !view.webContents.isDestroyed()) view.webContents.close()
        return
      }
      panel = view
      window.contentView.addChildView(panel)
    }
    const zoom = host.getZoomFactor()
    const size = window.getContentBounds()
    const x = Math.max(0, Math.min(size.width, Math.round(bounds.x * zoom)))
    const y = Math.max(0, Math.min(size.height, Math.round(bounds.y * zoom)))
    panel.setBounds({ x, y, width: Math.max(0, Math.min(size.width - x, Math.round(bounds.width * zoom))), height: Math.max(0, Math.min(size.height - y, Math.round(bounds.height * zoom))) })
    panel.setVisible(true)
  })
}
