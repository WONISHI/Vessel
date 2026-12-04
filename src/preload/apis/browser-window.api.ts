import { ipcRenderer } from "electron"
import type { BrowserDetachRequest, StandaloneBrowserState } from "../../shared/browser-standalone"

export const browserWindowAPI = {
  detachBrowserTab: (request: BrowserDetachRequest): Promise<void> => ipcRenderer.invoke("browser:detach-tab", request),
  getStandaloneBrowserState: (): Promise<StandaloneBrowserState> => ipcRenderer.invoke("browser:standalone-info"),
  getBrowserWindowPinned: (): Promise<boolean> => ipcRenderer.invoke("browser:window-pinned"),
  setBrowserWindowPinned: (pinned: boolean): Promise<boolean> => ipcRenderer.invoke("browser:set-window-pinned", pinned),
  browserStandaloneReady: (): Promise<void> => ipcRenderer.invoke("browser:standalone-ready")
}
