import type { WebContents } from "electron"
import { matchesShortcut } from "@vessel/utils"

/** Keep tab navigation available in page frames and the native DevTools surface. */
export function registerBrowserTabShortcuts(host: WebContents) {
  let enabled = false
  host.on("ipc-message", (_event, channel, value) => {
    if (channel === "browser:tab-shortcuts-enabled") enabled = value === true
  })
  host.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) enabled = false
  })
  const keydown = (event: Electron.Event, input: Electron.Input) => {
    if (!enabled || host.isDestroyed() || input.type !== "keyDown") return
    const direction = matchesShortcut(input, "browserPreviousTab") ? -1 : matchesShortcut(input, "browserNextTab") ? 1 : 0
    if (!direction) return
    event.preventDefault()
    if (!input.isAutoRepeat) {
      // The outgoing guest may become hidden; keep a live keyboard destination.
      host.focus()
      host.send("browser:switch-adjacent-tab", direction)
    }
  }
  const attached = new WeakSet<WebContents>()
  const attach = (source: WebContents) => {
    if (attached.has(source)) return
    attached.add(source)
    source.on("before-input-event", keydown)
    source.on("devtools-opened", () => {
      const tools = source.devToolsWebContents
      if (tools && !tools.isDestroyed()) attach(tools)
    })
  }
  attach(host)
  host.on("did-attach-webview", (_event, guest) => attach(guest))
}
