import type { NetworkTestAPI } from "@vessel/type/network-test"
import type { DatabaseSyncAPI } from "@vessel/type/database-sync"
import type { LayoutPreferencesAPI } from "@vessel/type/layout-preferences"
import type { WorkspaceGraph } from "@vessel/workspace"
import type { AppUpdateAPI } from "../../shared/app-update"
import type { NativeMenuAPI } from "@vessel/type"
import type { ElectronAPI } from "@electron-toolkit/preload"
import type { BrowserExtensionsAPI, BrowserProxyAPI, BrowserToolsAPI, FileWatchAPI, ImageFile, SettingsAPI, TerminalAPI, TodosAPI, TransitFile } from "@vessel/type"

/** 工作区中的文件信息。 */
interface WorkspaceFile {
  name: string
  path: string
}

/** 数据库保存后返回的完整工作区数据。 */
interface WorkspaceData {
  id: number
  name: string
  path: string
  files: WorkspaceFile[]
  deviceId: string
  sessionId: string
  firstOpenedAt: string
  lastOpenedAt: string
  openedAt: string
  openCount: number
}

/** 最近打开的工作区。 */
interface RecentWorkspace {
  id: number
  name: string
  path: string
  fileCount: number
  firstOpenedAt: string
  lastOpenedAt: string
  openCount: number
  isAvailable: boolean
  deviceId: string
}

/** 工作区的一次打开记录。 */
interface WorkspaceOpenRecord {
  id: number
  workspaceId: number
  deviceId: string
  sessionId: string
  path: string
  fileCount: number
  openedAt: string
  hostname: string
  osType: string
  osRelease: string
  osVersion: string
  cpuModel: string
  cpuCount: number
  totalMemory: number
  locale: string
  timezone: string
  appVersion: string
  electronVersion: string
  nodeVersion: string
  platform: string
  arch: string
}

/** 当前设备和运行环境信息。 */
interface DeviceInfo {
  id: string
  hostname: string
  platform: string
  arch: string
  osType: string
  osRelease: string
  osVersion: string
  cpuModel: string
  cpuCount: number
  totalMemory: number
  locale: string
  timezone: string
  appVersion: string
  electronVersion: string
  nodeVersion: string
  firstSeenAt: string
  lastSeenAt: string
}

/** SQLite 数据库信息。 */
interface StorageInfo {
  databasePath: string
  databaseVersion: number
  deviceId: string
  sessionId: string
}

/** preload 暴露给 React 渲染进程的完整 API。 */
interface VesselAPI extends NetworkTestAPI, LayoutPreferencesAPI, DatabaseSyncAPI, AppUpdateAPI, BrowserProxyAPI, BrowserToolsAPI, SettingsAPI, BrowserExtensionsAPI, TodosAPI, TerminalAPI, FileWatchAPI, NativeMenuAPI {
  detachBrowserTab: typeof import("../../preload/apis/browser-window.api").browserWindowAPI.detachBrowserTab
  getStandaloneBrowserState: typeof import("../../preload/apis/browser-window.api").browserWindowAPI.getStandaloneBrowserState
  browserStandaloneReady: typeof import("../../preload/apis/browser-window.api").browserWindowAPI.browserStandaloneReady
  getBrowserWindowPinned: typeof import("../../preload/apis/browser-window.api").browserWindowAPI.getBrowserWindowPinned
  setBrowserWindowPinned: typeof import("../../preload/apis/browser-window.api").browserWindowAPI.setBrowserWindowPinned
  getWindowFullscreenState(): Promise<boolean>
  onWindowFullscreenChanged(callback: (fullscreen: boolean) => void): () => void
  onPageFullscreenShortcut(callback: () => void): () => void
  onBrowserTabShortcut(callback: (direction: -1 | 1) => void): () => void
  browserFaviconData(id: number, url: string, options?: { fresh?: boolean }): Promise<string | undefined>
  browserPageAction(id: number, action: string, point?: { x: number; y: number }): Promise<string | undefined>
  vaultRequest(action: string, data?: Record<string, string>): Promise<any>
  onVaultCandidate(callback: (candidate: { id: string; origin: string; username: string }) => void): () => void
  moveImageToAttachments(root: string, path: string): Promise<string>
  listAttachments(root: string): Promise<Array<{ name: string; path: string; size: number; relativePath: string; mtime: number }>>
  translateText(text: string, from: string, to: string): Promise<{ text: string; detectedLanguage: string; alternatives?: { word: string; partOfSpeech: string; meanings: string[] }[] }>
  getGitDecorations: (cwd: string) => Promise<{ entries: { path: string; code: "M" | "A" | "U" | "D" | "C" | "R" }[] } | null>
  getPerformanceSnapshot: () => Promise<import("@vessel/type").PerformanceSnapshot>
  optimizeMemory: () => Promise<{ beforeBytes: number; afterBytes: number; targets: number; failed: number }>
  shareFilesToWechat: (root: string, paths: string[]) => Promise<{ opened: boolean }>
  getSystemInfo: () => Promise<import("@vessel/type").SystemInfo>
  searchContent(options: import("@vessel/type").ContentSearchOptions): Promise<import("@vessel/type").ContentSearchResult>
  generatePicsumImage(options: import("../../shared/picsum").PicsumSpec): Promise<import("../../shared/picsum").PicsumImage>
  exportPicsumImages(images: import("../../shared/picsum").PicsumImage[]): Promise<string | null>
  cancelContentSearch(): void
  onContentSearchProgress(callback: (progress: import("@vessel/type").ContentSearchProgress) => void): () => void
  pickSearchFolder(): Promise<string | null>
  readTransitClipboard(): Promise<string | { root: string; path: string; title: string }>
  importTransitImage(data: string, title?: string): Promise<{ root: string; path: string; title: string }>
  onFilePreviewUpdated(callback: (state: { items: { id: string; kind: "file"; title: string; root: string; content: string }[]; selected: string }) => void): () => void
  selectFilePreview(id: string): Promise<void>
  getFilePreviewTabs(): Promise<{ id: string; kind: "file"; title: string; root: string; content: string }[]>
  getFilePreview(): Promise<{ id: string; kind: "file"; title: string; root: string; content: string }>
  filePreviewAction(action: "close" | "maximize" | "minimize"): Promise<void>
  openTransitWindow(item: { kind: string; content: string; title: string; root?: string }, tabs?: { root: string; content: string }[]): Promise<void>
  pickOfficeFile(): Promise<{ token: string; name: string; bytes: Uint8Array } | null>
  convertOfficeMarkdown(name: string, bytes: Uint8Array): Promise<{ saved: boolean; path?: string }>
  setWindowAppearance(dark: boolean): Promise<void>
  commitOffice(name: string, bytes: Uint8Array, token?: string): Promise<{ saved: boolean; name?: string; token?: string }>
  renameOffice(token: string | undefined, name: string): Promise<string>
  importTransitFiles(): Promise<Array<{ root: string; path: string; title: string }>>
  readTransitFile(root: string, path: string): Promise<TransitFile>
  getExternalPathInfo(path: string): Promise<{ path: string; name: string; root: string; kind: "file" | "directory" }>
  getDroppedFilePath(file: File): string
  readOfficePath(path: string): Promise<{ token: string; name: string; bytes: Uint8Array }>
  openOffice(): Promise<string>
  saveOffice(name: string, bytes: Uint8Array): Promise<boolean>

  onBrowserControl: (callback: (delta?: { dx: number; dy: number }) => void) => () => void
  onBrowserDevtoolsPreview: (callback: (preview: { id: number; image?: string; token?: number; occluded?: boolean }) => void) => () => void
  onBrowserDevtoolsClosed: (callback: () => void) => () => void
  onOpenSettings: (callback: () => void) => () => void
  onCommandPalette: (callback: (command?: string) => void) => () => void
  onBrowserToggleDevtools: (callback: (id: number) => void) => () => void
  onBrowserFind: (callback: (id: number) => void) => () => void
  setBrowserQuickControlsEnabled(enabled: boolean): Promise<void>
  onBrowserQuickControls(callback: () => void): () => void
  setBrowserDevtools: (id: number | null, bounds?: { x: number; y: number; width: number; height: number }, appearance?: { font: string; size: number; language?: "zh" | "en-US"; detached?: boolean; hidden?: boolean; occluded?: boolean; pageTitle?: string; pageURL?: string; inspect?: { x: number; y: number; property?: string; targetKey?: string }; control?: { x: number; y: number; width: number; height: number; icon: string; color: string; background: string; border: string; shadow: string } }) => Promise<void>
  onNavigationRequest(callback: (request: { id: number; url: string; defaultCurrent: boolean; delayMs: number }) => void): () => void
  onNavigationDismiss(callback: (id: number) => void): () => void
  answerNavigation(id: number, current: boolean): Promise<void>
  onBrowserNewTab: (callback: (url: string, opener?: number) => void) => () => void
  takePendingMarkdownFiles: () => Promise<string[]>
  onOpenMarkdown: (callback: (path: string) => void) => () => void
  scanWorkspaceActivity: (root: string) => Promise<Record<string, { date: string; create: number; update: number; delete: number }>>
  readWorkspaceDirectory: (root: string, directory: string, options?: { includeIgnored?: boolean; respectGitIgnore?: boolean; hideAttachmentFolders?: boolean; metadata?: boolean }) => Promise<Array<{ name: string; path: string; type: "file" | "directory"; ctime?: number; mtime?: number }>>
  /** 选择文件夹并记录工作区打开信息。 */
  openDirectory: () => Promise<WorkspaceData | null>
  pickDirectory: () => Promise<{ name: string; path: string } | null>

  /** 获取最近打开的工作区。 */
  getRecentWorkspaces: (limit?: number) => Promise<RecentWorkspace[]>

  /** 获取指定工作区的打开记录。 */
  getWorkspaceOpenRecords: (workspaceId: number, limit?: number) => Promise<WorkspaceOpenRecord[]>

  /** 获取当前设备信息。 */
  getCurrentDevice: () => Promise<DeviceInfo>

  /** 根据 key 读取应用状态。 */
  getWorkspaceSession: <T>(key: string) => Promise<T | null>
  setWorkspaceSession: (key: string, value: unknown) => Promise<void>
  /** Device-local state kept by the main process, independent of the active data domain. */
  localState: { get: <T>(key: string) => Promise<T | null>; set: (key: string, value: unknown) => Promise<void> }
  getAppState: <T>(key: string) => Promise<T | null>

  /** 保存或覆盖应用状态。 */
  setAppState: (key: string, value: unknown) => Promise<void>

  /** 删除应用状态。 */
  deleteAppState: (key: string) => Promise<boolean>

  /** 获取数据库信息。 */
  listStorageTables: () => Promise<
    Array<{
      name: string
      rowCount: number
      columns: Array<{ name: string; type: string; primaryKey: number }>
    }>
  >
  readStorageTable: (
    name: string,
    page?: number,
    keyword?: string,
    pageSize?: number
  ) => Promise<{
    rows: Record<string, unknown>[]
    total: number
    page: number
  }>
  getStorageInfo: () => Promise<StorageInfo>

  /** 读取文件内容。 */
  restoreWorkspaceTabs(root: string, paths: string[]): Promise<Record<string, string | null>>
  sourceProjectPick(): Promise<string | null>
  sourceProjectStart(options: { root: string; config?: string; mode?: string; port?: number }): Promise<{ root: string; url: string; logs: string; running: boolean } | null>
  sourceProjectStatus(): Promise<{ root: string; url: string; logs: string; running: boolean } | null>
  sourceProjectStop(): Promise<void>
  openProjectInEditor(root: string, filePath?: string): Promise<string>
  revealWorkspaceFile: (root: string, path: string) => Promise<void>
  readClipboardImage: () => Promise<string | null>
  copyImage: (source: string) => Promise<void>
  readImageFile: (root: string, path: string) => Promise<ImageFile>
  readWikiLink: (root: string, target: string) => Promise<{ path: string; content: string }>
  saveObsidianImage: (root: string, documentPath: string, source: { bytes?: Uint8Array; url?: string; path?: string }) => Promise<{ name: string; path: string; reference: string }>
  resolveObsidianImage: (root: string, documentPath: string, reference: string) => Promise<string>
  getObsidianImageResource: (root: string, documentPath: string, reference: string) => Promise<string>
  collectMarkdownImages: (root: string, documentPath: string) => Promise<string[]>
  readObsidianImage: (root: string, documentPath: string, reference: string) => Promise<string>
  transferWorkspaceFiles: (root: string, paths: string[], destination: string, external: boolean, duplicate?: boolean) => Promise<{ source: string; target: string }[]>
  readClipboardFiles: () => Promise<string[]>
  copyWorkspaceFiles: (root: string, paths: string[]) => Promise<void>
  pasteWorkspaceFiles: (root: string, destination: string) => Promise<{ source: string; target: string }[]>
  mutateWorkspaceFile: (root: string, path: string, name?: string) => Promise<string>
  startJsonShare: (content: string, document?: string) => Promise<import("@vessel/type").JsonShareInfo>
  getJsonShare: (document?: string) => Promise<import("@vessel/type").JsonShareInfo | null>
  stopJsonShare: (document?: string) => Promise<void>
  getCodeDefinitions: (request: import("@vessel/type").CodeDefinitionRequest) => Promise<import("@vessel/type").CodeDefinition[]>
  getCodeDiagnostics: (path: string, content: string) => Promise<import("@vessel/type").CodeDiagnostic[]>
  getProjectDiagnostics: (request: import("@vessel/type").ProjectDiagnosticsRequest) => Promise<import("@vessel/type").ProjectDiagnosticsResult>
  getProjectLanguage: (request: import("@vessel/type").ProjectLanguageRequest) => Promise<import("@vessel/type").ProjectLanguageResult>
  applyProjectEdits: (root: string, edits: import("@vessel/type").ProjectEditWrite[]) => Promise<void>
  formatVueFile: (path: string, source: string, options: { tabSize: number; insertSpaces: boolean }) => Promise<string>
  formatCodeFile: (path: string, source: string, options: { tabSize: number; insertSpaces: boolean }) => Promise<string | null>
  replaceSearchContent: (root: string, edits: import("@vessel/type").ProjectEditWrite[]) => Promise<void>
  createWorkspaceEntry: (root: string, parent: string, name: string, kind: "file" | "directory") => Promise<{ name: string; path: string; type: "file" | "directory" }>
  readWorkspaceGraph: (root: string, requestId?: string) => Promise<WorkspaceGraph>
  onWorkspaceGraphProgress: (callback: (value: { root: string; requestId?: string; graph: WorkspaceGraph }) => void) => () => void
  cancelWorkspaceGraph: () => Promise<void>
  openExternal: (href: string) => Promise<void>
  queryBase: typeof import("@preload/apis/files.api").filesAPI.queryBase
  readContent: (path: string) => Promise<string>

  /** 保存文件内容。 */
  saveContent: (path: string, content: string) => Promise<void>

  /** 打开或关闭开发者工具。 */
  prepareDeleteObsidianImage: (root: string, documentPath: string, reference: string) => Promise<string>
  deleteObsidianImage: (root: string, documentPath: string, reference: string, confirmedPath: string) => Promise<boolean>
  openDevTool: () => Promise<void>
  previewScreenshot: () => Promise<void>
  openScreenshotSettings: (bounds: Electron.Rectangle | null) => Promise<void>
  onRequestClose?: (callback: () => void) => () => void
  confirmQuit?: () => Promise<void>
  reportCrash?: (crashed: boolean) => Promise<void>
  relaunchApp?: () => Promise<void>
  reloadWindow?: () => Promise<void>
  git: typeof import("@preload/apis/git.api").gitAPI
  apiClient: typeof import("@preload/apis/api-client.api").apiClientAPI
  connections: typeof import("@preload/apis/connections.api").connectionsAPI
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: unknown
    electronAPI: VesselAPI
    git: typeof import("@preload/apis/git.api").gitAPI
    apiClient: typeof import("@preload/apis/api-client.api").apiClientAPI
  }
}

export {}
