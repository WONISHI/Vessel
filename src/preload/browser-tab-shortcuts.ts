import { ipcRenderer } from "electron"

let subscribers = 0
let scheduled = false
const sync = () => {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    ipcRenderer.send("browser:tab-shortcuts-enabled", subscribers > 0)
  })
}

/** Only the visible, focused browser subscribes; coalesce tab-switch handoffs. */
export function onBrowserTabShortcut(callback: (direction: -1 | 1) => void) {
  const listener = (_event: Electron.IpcRendererEvent, direction: unknown) => {
    if (direction === -1 || direction === 1) callback(direction)
  }
  ipcRenderer.on("browser:switch-adjacent-tab", listener)
  subscribers++
  sync()
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    ipcRenderer.removeListener("browser:switch-adjacent-tab", listener)
    subscribers--
    sync()
  }
}
