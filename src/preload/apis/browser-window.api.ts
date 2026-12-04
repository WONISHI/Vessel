import { ipcRenderer } from "electron"
import type { BrowserDetachRequest, StandaloneBrowserState } from "../../shared/browser-standalone"

export const browserWindowAPI = {
  detachBrowserTab: (request: BrowserDetachRequest): Promise<void> => ipcRenderer.invoke("browser:detach-tab", request),
  getStandaloneBrowserState: (): Promise<StandaloneBrowserState> => ipcRenderer.invoke("browser:standalone-info"),
  browserStandaloneReady: (): Promise<void> => ipcRenderer.invoke("browser:standalone-ready")
}
