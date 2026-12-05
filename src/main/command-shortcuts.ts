import type { WebContents } from "electron"
import { commandShortcutIds, matchesShortcut } from "@vessel/utils"

/** Native input also covers child frames, whose DOM events never reach the shell. */
export function registerCommandShortcuts(host: WebContents) {
  let enabled = false
  host.on("ipc-message", (_event, channel, value) => {
    if (channel === "app:command-shortcuts-enabled") enabled = value === true
  })
  host.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) enabled = false
  })
  const keydown = (event: Electron.Event, input: Electron.Input) => {
    if (!enabled || host.isDestroyed() || input.type !== "keyDown") return
    // Cmd/Ctrl K belongs to the page or Markdown editor; keep its DOM handling.
    const command = commandShortcutIds.find(id => id !== "visitLink" && matchesShortcut(input, id))
    if (!command) return
    event.preventDefault()
    if (input.isAutoRepeat) return
    // A palette opened from a guest must receive keyboard input immediately.
    if (command !== "toggleTheme" && command !== "showControls" && command !== "hideControls") host.focus()
    host.send("app:command", command)
  }
  host.on("before-input-event", keydown)
  host.on("did-attach-webview", (_event, guest) => {
    guest.on("before-input-event", keydown)
  })
}
