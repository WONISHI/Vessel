import { BrowserWindow, webContents } from "electron"

/** macOS can activate the native window before it restores a keyboard destination.
 * Repair that gap without disturbing a focused editor, guest, or DevTools panel.
 */
export function registerWindowKeyboardFocus(window: BrowserWindow) {
  let pending: ReturnType<typeof setTimeout> | undefined
  const cancel = () => { clearTimeout(pending); pending = undefined }
  const restore = () => {
    pending = undefined
    if (window.isDestroyed() || !window.isFocused() || !window.isVisible() || window.isMinimized() || !window.isEnabled() || window.webContents.isDestroyed()) return
    const current = webContents.getFocusedWebContents()
    if (current && !current.isDestroyed() && current.isFocused()) {
      let root = current
      while (root.hostWebContents && !root.hostWebContents.isDestroyed()) root = root.hostWebContents
      if (root === window.webContents || BrowserWindow.fromWebContents(current) === window) return
    }
    window.webContents.focus()
  }
  const schedule = () => {
    cancel()
    // Let Chromium restore the previous guest/frame first.
    pending = setTimeout(restore, 0)
  }
  window.on("focus", schedule)
  window.on("blur", cancel)
  window.once("closed", () => {
    cancel()
    window.removeListener("focus", schedule)
    window.removeListener("blur", cancel)
  })
}
