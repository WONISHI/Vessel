import { networkTestAPI } from "./apis/network-test.api"
import { databaseSyncAPI } from "./apis/database-sync.api"
import type { LayoutPreferences } from "@vessel/type/layout-preferences"
import type { AppUpdateState } from "../shared/app-update"
import { electronAPI } from "@electron-toolkit/preload"
import { browserExtensionsAPI } from "@preload/apis/browser-extensions.api"
import { browserProxyAPI } from "@preload/apis/browser-proxy.api"
import { developerAPI } from "@preload/apis/developer.api"
import { nativeMenuAPI } from "@preload/apis/native-menu.api"
import { fileWatchAPI } from "@preload/apis/file-watch.api"
import { terminalAPI } from "@preload/apis/terminal.api"
import { todosAPI } from "@preload/apis/todos.api"
import { welcomeAPI } from "@preload/apis/welcome.api"
import type { AppSettings, BackupLogs, BackupStatus, BrowserBookmark, BrowserDevice, BrowserSavedFile, TransitFile } from "@vessel/type"
import { contextBridge, ipcRenderer, webUtils } from "electron"

import { apiClientAPI } from "@preload/apis/api-client.api"
import { connectionsAPI } from "@preload/apis/connections.api"
import { filesAPI } from "@preload/apis/files.api"
import { browserWindowAPI } from "@preload/apis/browser-window.api"
import { gitAPI } from "@preload/apis/git.api"
import { onPageFullscreenShortcut } from "./page-fullscreen-shortcut"

const api = {}

const vesselAPI = {
  /** Device-local state kept by the main process (a file in userData), independent of the active data domain. */
  localState: {
    get: <T,>(key: string): Promise<T | null> => ipcRenderer.invoke('local-state:get', key),
    set: (key: string, value: unknown): Promise<void> => ipcRenderer.invoke('local-state:set', key, value)
  },
  layoutPreferences: {
    get: (legacy?: Partial<LayoutPreferences>): Promise<LayoutPreferences> => ipcRenderer.invoke('layout-preferences:get', legacy),
    set: (patch: Partial<LayoutPreferences>): Promise<LayoutPreferences> => ipcRenderer.invoke('layout-preferences:set', patch),
    onChanged: (callback: (value: LayoutPreferences) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, value: LayoutPreferences) => callback(value)
      ipcRenderer.on('layout-preferences:changed', listener)
      return () => ipcRenderer.removeListener('layout-preferences:changed', listener)
    }
  },
  listBrowserDownloads: () => ipcRenderer.invoke("browser:downloads:list"),
  previewBrowserDownload: (id: number): Promise<string> => ipcRenderer.invoke("browser:downloads:preview", id),
  removeBrowserDownload: (id: number): Promise<void> => ipcRenderer.invoke("browser:downloads:remove", id),
  revealBrowserDownload: (id: number): Promise<void> => ipcRenderer.invoke("browser:downloads:reveal", id),
  onBrowserDownloadsUpdated: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on("browser:downloads-updated", listener)
    return () => ipcRenderer.removeListener("browser:downloads-updated", listener)
  },
  onBrowserFileSaved: (callback: (file: BrowserSavedFile) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, file: BrowserSavedFile) => callback(file)
    ipcRenderer.on("browser:file-saved", handler)
    return () => ipcRenderer.removeListener("browser:file-saved", handler)
  },
  browserFaviconData: (id: number, url: string, options?: { fresh?: boolean }) => ipcRenderer.invoke("browser:favicon-data", id, url, options),
  readBookmarkIconPage: (url: string) => ipcRenderer.invoke("browser:bookmarks:icon-page", url),
  listBrowserFrames: (id: number) => ipcRenderer.invoke("browser:frames:list", id),
  browserPageAction: (id: number, action: string, point?: { x: number; y: number }) => ipcRenderer.invoke("browser:page-action", id, action, point),
  vaultRequest: (action: string, data?: Record<string, string>) => ipcRenderer.invoke("vault:request", action, data),
  onVaultCandidate: (callback: (candidate: { id: string; origin: string; username: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, candidate: { id: string; origin: string; username: string }) => callback(candidate)
    ipcRenderer.on("vault:candidate", handler)
    return () => ipcRenderer.removeListener("vault:candidate", handler)
  },
  moveImageToAttachments: (root: string, path: string) => ipcRenderer.invoke("attachments:moveImage", root, path),
  listAttachments: (root: string) => ipcRenderer.invoke("attachments:list", root),
  translateText: (text: string, from: string, to: string) => ipcRenderer.invoke("tools:translate", text, from, to),
  onFilePreviewUpdated: (callback: (state: { items: { id: string; kind: "file"; title: string; root: string; content: string }[]; selected: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: Parameters<typeof callback>[0]) => callback(state)
    ipcRenderer.on("preview:updated", handler)
    return () => ipcRenderer.removeListener("preview:updated", handler)
  },
  selectFilePreview: (id: string) => ipcRenderer.invoke("preview:select", id),
  getFilePreviewTabs: () => ipcRenderer.invoke("preview:tabs"),
  getFilePreview: () => ipcRenderer.invoke("preview:data"),
  filePreviewAction: (action: "close" | "maximize" | "minimize") => ipcRenderer.invoke("preview:action", action),
  /** Synchronizes browser bookmarks. */
  syncBrowserBookmarks: (items: BrowserBookmark[], iconsOnly?: boolean) => ipcRenderer.invoke("browser:bookmarks:sync", items, iconsOnly),

  /** Returns browser bookmarks. */
  getBrowserBookmarks: (): Promise<BrowserBookmark[]> => ipcRenderer.invoke("browser:bookmarks:get"),

  /** Handles browser bookmarks updated events. */
  onBrowserBookmarksUpdated: (callback: (items: BrowserBookmark[]) => void) => {
    /** Performs the handler operation. */
    const handler = (_event: Electron.IpcRendererEvent, items: BrowserBookmark[]) => callback(items)
    ipcRenderer.on("browser:bookmarks-updated", handler)
    return () => {
      ipcRenderer.removeListener("browser:bookmarks-updated", handler)
    }
  },

  /** Lists browser history. */
  createBrowserPrivateSession: () => ipcRenderer.invoke("browser:private:create"),
  closeBrowserPrivateSession: () => ipcRenderer.invoke("browser:private:close"),
  listBrowserHistory: () => ipcRenderer.invoke("browser:history:list"),
  recordBrowserFavicon: (id: number, page: string, favicon: string) => ipcRenderer.invoke("browser:history:favicon", id, page, favicon),

  /** Deletes browser history. */
  deleteBrowserHistory: (id: number | null) => ipcRenderer.invoke("browser:history:delete", id),

  /** Performs the print browser page operation. */
  reloadBrowserTab: (id: number): Promise<void> => ipcRenderer.invoke("browser:reload-tab", id),
  stopBrowserTab: (id: number): Promise<void> => ipcRenderer.invoke("browser:stop-tab", id),
  printBrowserPage: (id: number) => ipcRenderer.invoke("browser:print", id),

  /** Lists browser devices. */
  listBrowserDevices: () => ipcRenderer.invoke("browser:devices"),

  /** Performs the emulate browser device operation. */
  emulateBrowserDevice: (id: number, device: BrowserDevice | null) => ipcRenderer.invoke("browser:emulate", id, device),

  getAppUpdate: (): Promise<AppUpdateState> => ipcRenderer.invoke("app-update:get"),
  checkAppUpdate: (): Promise<void> => ipcRenderer.invoke("app-update:check"),
  downloadAppUpdate: (): Promise<void> => ipcRenderer.invoke("app-update:download"),
  installAppUpdate: (): Promise<void> => ipcRenderer.invoke("app-update:install"),
  onAppUpdate: (callback: (state: AppUpdateState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppUpdateState) => callback(state)
    ipcRenderer.on("app-update:state", listener)
    return () => { ipcRenderer.removeListener("app-update:state", listener) }
  },

  /** Returns settings. */
  chooseAvatar: (): Promise<string | null> => ipcRenderer.invoke("settings:choose-avatar"),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke("settings:get"),
  getBackupExportSecret: (workspacePath?: string): Promise<string> => ipcRenderer.invoke("settings:backup-export-secret", workspacePath),

  /** Saves settings. */
  saveSettings: (settings: AppSettings, secret?: string): Promise<AppSettings> => ipcRenderer.invoke("settings:save", settings, secret),

  /** Returns settings info. */
  getSettingsInfo: (): Promise<{ version: string; electron: string; node: string; deviceName: string }> => ipcRenderer.invoke("settings:info"),

  /** Tests backup. */
  testBackup: (settings: AppSettings["backup"], secret?: string): Promise<void> => ipcRenderer.invoke("settings:test", settings, secret),

  /** Sets backup workspace. */
  setBackupWorkspace: (path: string | null): Promise<void> => ipcRenderer.invoke("settings:workspace", path),

  /** Runs backup. */
  runBackup: (file?: string, workspace?: string): Promise<BackupStatus> => ipcRenderer.invoke("settings:backup", file, workspace),

  /** Performs the preview backup operation. */
  previewBackup: (): Promise<BackupStatus> => ipcRenderer.invoke("settings:preview"),

  /** Returns backup logs. */
  getBackupLogs: (): Promise<BackupLogs> => ipcRenderer.invoke("settings:logs"),

  /** Clears backup logs. */
  clearBackupLogs: (): Promise<void> => ipcRenderer.invoke("settings:logs:clear"),

  /** Returns backup status. */
  getBackupStatus: (): Promise<BackupStatus> => ipcRenderer.invoke("settings:status"),

  /** Imports local files using the native picker. */
  importTransitFiles: (): Promise<Array<{ root: string; path: string; title: string }>> => ipcRenderer.invoke("transit:import-files"),
  /** Reads a file for transit preview. */
  readTransitFile: (root: string, path: string): Promise<TransitFile> => ipcRenderer.invoke("transit:read-file", root, path),

  /** Synchronizes native window chrome with the applied renderer theme. */
  setWindowAppearance: (dark: boolean): Promise<void> => ipcRenderer.invoke("app:appearance", dark),
  getWindowFullscreenState: (): Promise<boolean> => ipcRenderer.invoke("app:window-fullscreen"),
  onWindowFullscreenChanged: (callback: (fullscreen: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, fullscreen: boolean) => callback(fullscreen)
    ipcRenderer.on("app:window-fullscreen-changed", listener)
    return () => ipcRenderer.removeListener("app:window-fullscreen-changed", listener)
  },
  /** Picks an Office document. */
  pickOfficeFile: (): Promise<{ token: string; name: string; bytes: Uint8Array } | null> => ipcRenderer.invoke("office:pick"),

  /** Converts the current Office export and asks for an output folder. */
  /** Performs the commit office operation. */
  commitOffice: (name: string, bytes: Uint8Array, token?: string): Promise<{ saved: boolean; name?: string; token?: string }> => ipcRenderer.invoke("office:commit", name, bytes, token),

  /** Renames office. */
  renameOffice: (token: string | undefined, name: string): Promise<string> => ipcRenderer.invoke("office:rename", token, name),

  /** Reads transit clipboard. */
  readTransitClipboard: (): Promise<string | { root: string; path: string; title: string }> => ipcRenderer.invoke("transit:clipboard"),
  importTransitImage: (data: string, title?: string): Promise<{ root: string; path: string; title: string }> => ipcRenderer.invoke("transit:import-image", data, title),

  /** Opens transit window. */
  openTransitWindow: (item: { kind: string; content: string; title: string; root?: string }, tabs?: { root: string; content: string }[]): Promise<void> => ipcRenderer.invoke("transit:window", item, tabs),

  /** Saves office. */
  saveOffice: (name: string, bytes: Uint8Array): Promise<boolean> => ipcRenderer.invoke("office:save", name, bytes),

  /** Returns external path info. */
  getExternalPathInfo: (path: string): Promise<{ path: string; name: string; root: string; kind: "file" | "directory" }> => ipcRenderer.invoke("external:path-info", path),

  /** Returns dropped file path. */
  getDroppedFilePath: (file: File): string => webUtils.getPathForFile(file),

  /** Reads office path. */
  readOfficePath: (path: string) => ipcRenderer.invoke("office:read-path", path),

  /** Opens office. */
  openOffice: (): Promise<string> => ipcRenderer.invoke("office:open"),
  ...terminalAPI,
  ...browserExtensionsAPI,
  ...browserProxyAPI,
  ...fileWatchAPI,

  onBrowserControl: (callback: (delta?: { dx: number; dy: number }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, delta?: { dx: number; dy: number }) => callback(delta)
    ipcRenderer.on("browser:control", listener)
    return () => ipcRenderer.removeListener("browser:control", listener)
  },

  onBrowserDevtoolsPreview: (callback: (preview: { id: number; image?: string; token?: number; occluded?: boolean }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, preview: Parameters<typeof callback>[0]) => callback(preview)
    ipcRenderer.on("browser:devtools-preview", listener)
    return () => ipcRenderer.removeListener("browser:devtools-preview", listener)
  },

  /** Handles browser devtools closed events. */
  onBrowserDevtoolsClosed: (callback: () => void) => {
    ipcRenderer.on("browser:devtools-closed", callback)
    return () => ipcRenderer.removeListener("browser:devtools-closed", callback)
  },

  /** Handles request close events. */
  onRequestClose: (callback: () => void) => {
    /** Performs the listener operation. */
    const listener = () => callback()
    ipcRenderer.on("app:request-close", listener)
    return () => ipcRenderer.removeListener("app:request-close", listener)
  },

  /** Performs the confirm quit operation. */
  confirmQuit: (): Promise<void> => ipcRenderer.invoke("app:confirm-quit"),

  /** Performs the report crash operation. */
  reportCrash: (crashed: boolean): Promise<void> => ipcRenderer.invoke("app:report-crash", crashed),

  /** Performs the relaunch app operation. */
  relaunchApp: (): Promise<void> => ipcRenderer.invoke("app:relaunch"),

  /** Reloads window. */
  reloadWindow: (): Promise<void> => ipcRenderer.invoke("app:reload"),

  /** Opens the settings route when requested by the native application menu. */
  onOpenSettings: (callback: () => void) => {
    /** Forwards the native menu event without exposing IPC objects. */
    const listener = () => callback()
    ipcRenderer.on("app:open-settings", listener)
    return () => ipcRenderer.removeListener("app:open-settings", listener)
  },

  /** Handles command palette events. */
  onCommandPalette: (callback: (command?: string) => void) => {
    /** Performs the listener operation. */
    const listener = (_event: Electron.IpcRendererEvent, command?: string) => callback(command)
    ipcRenderer.on("app:command", listener)
    return () => ipcRenderer.removeListener("app:command", listener)
  },

  /** Handles browser toggle devtools events. */
  onBrowserToggleDevtools: (callback: (id: number) => void) => {
    /** Performs the listener operation. */
    const listener = (_event: Electron.IpcRendererEvent, id: number) => callback(id)
    ipcRenderer.on("browser:toggle-devtools", listener)
    return () => ipcRenderer.removeListener("browser:toggle-devtools", listener)
  },

  onPageFullscreenShortcut,

  /** Handles browser find events. */
  setBrowserQuickControlsEnabled: (enabled: boolean): Promise<void> => ipcRenderer.invoke("browser:quick-controls-enabled", enabled),
  onBrowserQuickControls: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on("browser:quick-controls", listener)
    return () => ipcRenderer.removeListener("browser:quick-controls", listener)
  },

  /** Handles browser find events. */
  onBrowserFind: (callback: (id: number) => void) => {
    /** Performs the listener operation. */
    const listener = (_event: Electron.IpcRendererEvent, id: number) => callback(id)
    ipcRenderer.on("browser:find", listener)
    return () => ipcRenderer.removeListener("browser:find", listener)
  },

  /** Sets browser devtools. */
  setBrowserDevtoolsPreviewReady: (token: number): Promise<void> => ipcRenderer.invoke("browser:devtools-preview-ready", token),
  setBrowserDevtoolsTransition: (token: number, active: boolean): Promise<{ id: number; image: string } | undefined> => ipcRenderer.invoke("browser:devtools-transition", token, active),
  setBrowserDevtools: (id: number | null, bounds?: Electron.Rectangle, appearance?: { font: string; size: number; language?: "zh" | "en-US"; detached?: boolean; hidden?: boolean; occluded?: boolean; pageTitle?: string; pageURL?: string; inspect?: { x: number; y: number; property?: string; targetKey?: string }; control?: { x: number; y: number; width: number; height: number; icon: string; color: string; background: string; border: string; shadow: string } }): Promise<void> => ipcRenderer.invoke("browser:devtools", id, bounds, appearance),

  /** Handles browser new tab events. */
  onNavigationRequest: (callback: (request: { id: number; url: string; defaultCurrent: boolean; delayMs: number }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: { id: number; url: string; defaultCurrent: boolean; delayMs: number }) => callback(request)
    ipcRenderer.on("browser:navigation-request", listener)
    return () => { ipcRenderer.removeListener("browser:navigation-request", listener) }
  },
  onNavigationDismiss: (callback: (id: number) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, id: number) => callback(id)
    ipcRenderer.on("browser:navigation-dismiss", listener)
    return () => { ipcRenderer.removeListener("browser:navigation-dismiss", listener) }
  },
  answerNavigation: (id: number, current: boolean): Promise<void> => ipcRenderer.invoke("browser:navigation-answer", id, current),
  onBrowserNewTab: (callback: (url: string, opener?: number) => void) => {
    /** Performs the handler operation. */
    const handler = (_event: Electron.IpcRendererEvent, url: string, opener?: number) => callback(url, opener)
    ipcRenderer.on("browser:new-tab", handler)
    return () => {
      ipcRenderer.removeListener("browser:new-tab", handler)
    }
  },

  /** Performs the take pending markdown files operation. */
  takePendingMarkdownFiles: (): Promise<string[]> => ipcRenderer.invoke("markdown:pending"),

  /** Handles open markdown events. */
  onOpenMarkdown: (callback: (path: string) => void) => {
    /** Performs the handler operation. */
    const handler = (_event: Electron.IpcRendererEvent, path: string) => callback(path)
    ipcRenderer.on("markdown:open", handler)
    return () => {
      ipcRenderer.removeListener("markdown:open", handler)
    }
  },
  ...databaseSyncAPI,
  ...todosAPI,
  ...welcomeAPI,
  ...networkTestAPI,
  ...filesAPI,
  ...browserWindowAPI,
  ...developerAPI,
  ...nativeMenuAPI,
  git: gitAPI,
  apiClient: apiClientAPI,
  connections: connectionsAPI,
  ...gitAPI,
  ...apiClientAPI
}

ipcRenderer.on("settings:status-changed", (_event, status: BackupStatus) => {
  window.dispatchEvent(new CustomEvent("vessel:sync-status", { detail: status }))
})

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld("electron", electronAPI)
    contextBridge.exposeInMainWorld("api", api)
    contextBridge.exposeInMainWorld("electronAPI", vesselAPI)
    contextBridge.exposeInMainWorld("git", gitAPI)
    contextBridge.exposeInMainWorld("apiClient", apiClientAPI)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore 已在 index.d.ts 中声明
  window.electron = electronAPI

  // @ts-ignore 已在 index.d.ts 中声明
  window.api = api

  // @ts-ignore 已在 index.d.ts 中声明
  window.electronAPI = vesselAPI

  // @ts-ignore 已在 index.d.ts 中声明
  window.git = gitAPI

  // @ts-ignore 已在 index.d.ts 中声明
  window.apiClient = apiClientAPI
}
