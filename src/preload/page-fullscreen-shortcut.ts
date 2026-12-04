import { ipcRenderer } from "electron"

let subscribers = 0
let scheduled = false
const sync = () => {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    ipcRenderer.send("app:page-fullscreen-shortcut-enabled", subscribers > 0)
  })
}

/** Only eligible visible controllers subscribe. Coalesce effect cleanup/re-subscribe
 * so cached projects cannot disable the current page's native shortcut registration.
 */
export function onPageFullscreenShortcut(callback: () => void) {
  const listener = () => callback()
  ipcRenderer.on("app:toggle-page-fullscreen", listener)
  subscribers++
  sync()
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    ipcRenderer.removeListener("app:toggle-page-fullscreen", listener)
    subscribers--
    sync()
  }
}
