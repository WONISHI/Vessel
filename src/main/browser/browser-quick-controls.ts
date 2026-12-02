import type { WebContents } from "electron"
import { matchesShortcut } from "@vessel/utils"

/** Receive the shortcut before guest documents and their child frames handle keyboard input. */
export function registerBrowserQuickControls(host: WebContents) {
  let enabled = false
  host.ipc.handle("browser:quick-controls-enabled", (_event, value: unknown) => {
    enabled = value === true
  })
  const keydown = (event: Electron.Event, input: Electron.Input) => {
    if (!enabled || input.type !== "keyDown" || !matchesShortcut(input, "browserQuickControls")) return
    event.preventDefault()
    if (input.isAutoRepeat || host.isDestroyed()) return
    host.focus()
    host.send("browser:quick-controls")
  }
  host.on("before-input-event", keydown)
  host.on("did-attach-webview", (_event, guest) => {
    guest.on("before-input-event", keydown)
  })
  host.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) enabled = false
  })
}
