import { contextBridge, ipcRenderer } from "electron"
import type { ClipboardHistoryAPI } from "@vessel/type"

const subscribe = (channel: string, callback: () => void) => {
  const listener = () => callback()
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}
const api: ClipboardHistoryAPI = {
  state: (filter) => ipcRenderer.invoke("clipboard:state", filter),
  copy: (id, plainText) => ipcRenderer.invoke("clipboard:copy", id, plainText),
  paste: (id, plainText) => ipcRenderer.invoke("clipboard:paste", id, plainText),
  pin: (id) => ipcRenderer.invoke("clipboard:pin", id),
  favorite: (id) => ipcRenderer.invoke("clipboard:favorite", id),
  annotate: (id, note, groupId) => ipcRenderer.invoke("clipboard:annotate", id, note, groupId),
  createGroup: (name) => ipcRenderer.invoke("clipboard:group-create", name),
  removeGroup: (id) => ipcRenderer.invoke("clipboard:group-remove", id),
  detail: (id) => ipcRenderer.invoke("clipboard:detail", id),
  remove: (id) => ipcRenderer.invoke("clipboard:remove", id),
  clear: () => ipcRenderer.invoke("clipboard:clear"),
  pause: (paused) => ipcRenderer.invoke("clipboard:pause", paused),
  keepOpen: (value) => ipcRenderer.invoke("clipboard:keep-open", value),
  close: () => ipcRenderer.invoke("clipboard:close"),
  onChange: (callback) => subscribe("clipboard:changed", callback),
  onShow: (callback) => subscribe("clipboard:show", callback)
}
contextBridge.exposeInMainWorld("clipboardAPI", api)
