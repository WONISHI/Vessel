import { contextBridge, ipcRenderer } from "electron"
contextBridge.exposeInMainWorld("screenshotAPI", {
  /** Performs the ready operation. */
  ready: () => ipcRenderer.invoke("shot:ready"),

  /** Performs the data operation. */
  data: () => ipcRenderer.invoke("shot:data"),

  writeImage: (image: string) => ipcRenderer.invoke("shot:write-image", image),
  saveImage: (bytes: Uint8Array, format: string) => ipcRenderer.invoke("shot:save-image", bytes, format),
  capture: () => ipcRenderer.invoke("shot:capture"),
  ignoreMouse: (ignore: boolean) => ipcRenderer.invoke("shot:ignore-mouse", ignore),
  cursor: () => ipcRenderer.invoke("shot:cursor"),

  /** Performs the finish operation. */
  finish: (image: string, pin: boolean) => ipcRenderer.invoke("shot:finish", image, pin),

  /** Closes close. */
  close: () => ipcRenderer.invoke("shot:close"),

  /** Focus the screenshot panel so textarea / IME can receive keys. */
  focus: () => ipcRenderer.invoke("shot:focus"),

  /** Lower alwaysOnTop while dashed text box is open so macOS IME candidates are not covered. */
  setTextEditing: (editing: boolean) => ipcRenderer.invoke("shot:text-editing", editing),

  translate: (text: string, target: string) => ipcRenderer.invoke("shot:translate", text, target),

  /** Copies text. */
  copyText: (text: string) => ipcRenderer.invoke("shot:copy-text", text),

  pinDrag: (value: { phase: "start" | "move" | "end"; x: number; y: number }) => ipcRenderer.invoke("shot:pin-drag", value),
  pinMenu: () => ipcRenderer.invoke("shot:pin-menu"),
  pinStyle: (style: { opacity?: number; shadow?: boolean }) => ipcRenderer.invoke("shot:pin-style", style),
  onPinStyleToggle: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on("shot:pin-style-toggle", handler)
    return () => ipcRenderer.removeListener("shot:pin-style-toggle", handler)
  },

  /** Copies copy. */
  copy: () => ipcRenderer.invoke("shot:copy")
})
