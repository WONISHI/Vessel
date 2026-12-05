import { ipcRenderer } from "electron"

let subscribers = 0
let scheduled = false
const sync = () => {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    ipcRenderer.send("app:command-shortcuts-enabled", subscribers > 0)
  })
}

/** Register native shortcuts only in windows with a mounted command controller. */
export function onCommandPalette(callback: (command?: string) => void) {
  const listener = (_event: Electron.IpcRendererEvent, command?: string) => callback(command)
  ipcRenderer.on("app:command", listener)
  subscribers++
  sync()
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    ipcRenderer.removeListener("app:command", listener)
    subscribers--
    sync()
  }
}
