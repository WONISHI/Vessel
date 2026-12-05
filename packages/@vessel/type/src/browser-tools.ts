export type HistoryEntry = {
  id: number
  url: string
  title: string
  visitedAt: number
  bookmarked?: boolean | number
  favicon?: string | null
}

export type BrowserBookmark = { url: string; title: string; favicon?: string }

export type BrowserDevice = {
  title: string
  width: number
  height: number
  deviceScaleFactor: number
  mobile: boolean
  userAgent: string
}

export type BrowserDownloadEntry = { fileStatus?: "available" | "missing" | "unavailable"; id: number; name: string; path: string; size: number; savedAt: number; source: "download" | "save" }

export type BrowserSavedFile = { name: string; url: string; source: "download" | "save" }
export type BrowserDevtoolsLanguage = "zh" | "en-US"

export type BrowserFrameInfo = {
  id: string; documentURL: string; depth: number; src: string; resolvedSrc: string
  name: string; title: string; elementId: string; sandbox: string; srcdoc: boolean
}
export type BrowserFramesSnapshot = {
  pageURL: string; total: number; items: BrowserFrameInfo[]; unreadableDocuments: number; truncated: boolean
}

export interface BrowserToolsAPI {
  listBrowserFrames(id: number): Promise<BrowserFramesSnapshot>
  setBrowserDevtoolsPreviewReady(token: number): Promise<void>
  setBrowserDevtoolsTransition(token: number, active: boolean): Promise<{ id: number; image: string } | undefined>
  createBrowserPrivateSession(): Promise<string>
  closeBrowserPrivateSession(): Promise<void>
  listBrowserDownloads(): Promise<BrowserDownloadEntry[]>
  previewBrowserDownload(id: number): Promise<string>
  copyBrowserSavedFile(url: string): Promise<void>
  revealBrowserDownload(id: number): Promise<void>
  removeBrowserDownload(id: number): Promise<void>
  onBrowserDownloadsUpdated(callback: () => void): () => void
  onBrowserFileSaved(callback: (file: BrowserSavedFile) => void): () => void
  syncBrowserBookmarks(items: BrowserBookmark[], iconsOnly?: boolean): Promise<void>
  getBrowserBookmarks(): Promise<BrowserBookmark[]>
  readBookmarkIconPage(url: string): Promise<{ url: string; head: string } | undefined>
  onBrowserBookmarksUpdated(callback: (items: BrowserBookmark[]) => void): () => void
  listBrowserHistory(): Promise<HistoryEntry[]>
  recordBrowserFavicon(id: number, page: string, favicon: string): Promise<void>
  deleteBrowserHistory(id: number | null): Promise<void>
  reloadBrowserTab(id: number): Promise<void>
  stopBrowserTab(id: number): Promise<void>
  printBrowserPage(id: number): Promise<void>
  listBrowserDevices(): Promise<BrowserDevice[]>
  emulateBrowserDevice(id: number, device: BrowserDevice | null): Promise<void>
}
