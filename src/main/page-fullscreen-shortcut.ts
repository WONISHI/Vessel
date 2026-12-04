import type { WebContents } from "electron"
import { matchesShortcut } from "@vessel/utils"

/** DOM events do not cross guest/iframe boundaries. Forward the same shortcut before
 * page scripts consume it; only the focused workspace/browser controller may act on it.
 * Do not focus the host here: the current web page/editor must keep its input focus.
 */
export function registerPageFullscreenShortcut(host: WebContents) {
  let enabled = false
  host.on("ipc-message", (_event, channel, value) => {
    if (channel === "app:page-fullscreen-shortcut-enabled") enabled = value === true
  })
  host.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) enabled = false
  })
  const keydown = (event: Electron.Event, input: Electron.Input) => {
    if (!enabled || host.isDestroyed() || input.type !== "keyDown" || !matchesShortcut(input, "pageFullscreen")) return
    event.preventDefault()
    if (!input.isAutoRepeat) host.send("app:toggle-page-fullscreen")
  }
  host.on("before-input-event", keydown)
  host.on("did-attach-webview", (_event, guest) => {
    guest.on("before-input-event", keydown)
  })
}
