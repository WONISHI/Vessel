import { createDomainDatabase } from "@main/database/data-domain"
import type { BrowserBookmark, BrowserDownloadEntry, HistoryEntry } from "@vessel/type"
import { isSiteIcon } from "../../shared/site-icon"
import { historyURLKey, isHistoryRedirect } from "@vessel/utils"
import Database from "better-sqlite3"
export class BrowserHistory {
  private db: Database.Database

  /** Initializes the instance and its required dependencies. */
  constructor(path: string) {
    this.db = createDomainDatabase(path)
    this.db.pragma("journal_mode = WAL")
    this.db.exec("CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, url TEXT NOT NULL, title TEXT NOT NULL, visitedAt INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS visits_time ON visits(visitedAt)")
    const columns = this.db.pragma("table_info(visits)") as { name: string }[]
    if (!columns.some((column) => column.name === "favicon")) this.db.exec("ALTER TABLE visits ADD COLUMN favicon TEXT")
    this.db.exec("CREATE TABLE IF NOT EXISTS bookmarks (url TEXT PRIMARY KEY, title TEXT NOT NULL, favicon TEXT)")
    const bookmarkColumns = this.db.pragma("table_info(bookmarks)") as { name: string }[]
    if (!bookmarkColumns.some((column) => column.name === "favicon")) this.db.exec("ALTER TABLE bookmarks ADD COLUMN favicon TEXT")
    this.db.exec("CREATE TABLE IF NOT EXISTS downloads (id INTEGER PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, size INTEGER NOT NULL, savedAt INTEGER NOT NULL, source TEXT NOT NULL)")
    this.prune()
    this.compact()
  }

  /** Performs the compact operation. */
  private compact() {
    const rows = this.db.prepare("SELECT * FROM visits ORDER BY visitedAt DESC, id DESC").all() as HistoryEntry[]
    const latest = new Map<string, HistoryEntry>()
    this.db.transaction(() => {
      for (const row of rows) {
        const key = historyURLKey(row.url),
          next = latest.get(key)
        if (isHistoryRedirect(row.url) || (next && next.visitedAt - row.visitedAt < 60_000)) this.delete(row.id)
        else latest.set(key, row)
      }
    })()
  }

  /** Performs the prune operation. */
  prune(now = Date.now()) {
    this.db.prepare("DELETE FROM visits WHERE visitedAt < ?").run(now - 30 * 86400000)
  }

  /** Adds add. */
  add(url: string, title: string, now = Date.now()) {
    if (isHistoryRedirect(url)) return
    if (!/^https?:\/\//i.test(url)) return
    this.prune(now)
    const recent = this.db.prepare("SELECT * FROM visits WHERE visitedAt >= ? ORDER BY visitedAt DESC, id DESC").all(now - 60_000) as HistoryEntry[]
    const existing = recent.find((entry) => historyURLKey(entry.url) === historyURLKey(url))
    if (existing) {
      this.db.prepare("UPDATE visits SET url=?, title=?, visitedAt=? WHERE id=?").run(url, title.slice(0, 1000), now, existing.id)
      return existing.id
    }
    return Number(this.db.prepare("INSERT INTO visits (url,title,visitedAt) VALUES (?,?,?)").run(url, title.slice(0, 1000), now).lastInsertRowid)
  }

  /** Performs the title operation. */
  title(id: number, title: string) {
    this.db.prepare("UPDATE visits SET title=? WHERE id=?").run(title.slice(0, 1000), id)
  }

  /** Performs the favicon operation. */
  favicon(id: number, icon: string, page?: string) {
    if (isSiteIcon(icon)) this.db.prepare("UPDATE visits SET favicon=? WHERE id=? AND (? IS NULL OR url=?) AND favicon IS NOT ?").run(icon, id, page ?? null, page ?? null, icon)
  }

  /** Sets bookmarks. */
  setBookmarks(items: BrowserBookmark[]): BrowserBookmark[] {
    if (!Array.isArray(items)) throw new Error("书签数据无效")
    const valid = items.filter((item) => item && typeof item.url === "string" && /^https?:\/\//i.test(item.url))
    return this.db.transaction(() => {
      const previous = new Map(this.getBookmarks().map(item => [item.url, item.favicon]))
      this.db.exec("DELETE FROM bookmarks")
      const insert = this.db.prepare("INSERT OR REPLACE INTO bookmarks(url,title,favicon) VALUES (?,?,?)")
      for (const item of valid) insert.run(item.url, String(item.title || item.url).slice(0, 1000), isSiteIcon(item.favicon) ? item.favicon : previous.get(item.url) ?? null)
      return this.getBookmarks()
    })()
  }

  /** Asynchronous image loads update metadata only for bookmarks that still exist. */
  setBookmarkIcons(items: BrowserBookmark[]): BrowserBookmark[] {
    return this.db.transaction(() => {
      const update = this.db.prepare("UPDATE bookmarks SET favicon=? WHERE url=? AND favicon IS NOT ?")
      for (const item of items) if (isSiteIcon(item.favicon)) update.run(item.favicon, item.url, item.favicon)
      return this.getBookmarks()
    })()
  }

  /** Returns bookmarks. */
  getBookmarks(): BrowserBookmark[] {
    const rows = this.db.prepare("SELECT url, title, favicon FROM bookmarks ORDER BY rowid ASC").all() as (Omit<BrowserBookmark, "favicon"> & { favicon: string | null })[]
    return rows.map(({ url, title, favicon }) => ({ url, title, ...(isSiteIcon(favicon) ? { favicon } : {}) }))
  }

  /** Lists list. */
  list(): HistoryEntry[] {
    this.prune()
    return this.db.prepare("SELECT visits.id, visits.url, visits.title, visits.visitedAt, COALESCE(visits.favicon, bookmarks.favicon) AS favicon, bookmarks.url IS NOT NULL AS bookmarked FROM visits LEFT JOIN bookmarks ON bookmarks.url=visits.url ORDER BY visitedAt DESC, id DESC").all() as HistoryEntry[]
  }

  /** Deletes delete. */
  delete(id: number | null) {
    if (id === null) this.db.exec("DELETE FROM visits")
    else if (Number.isSafeInteger(id)) this.db.prepare("DELETE FROM visits WHERE id=?").run(id)
  }

  addDownload(path: string, name: string, size: number, source: "download" | "save", now = Date.now()) {
    this.db.prepare("INSERT INTO downloads (path,name,size,savedAt,source) VALUES (?,?,?,?,?)").run(path, name, size, now, source)
  }

  listDownloads(): BrowserDownloadEntry[] {
    return this.db.prepare("SELECT * FROM downloads ORDER BY savedAt DESC, id DESC").all() as BrowserDownloadEntry[]
  }

  removeDownload(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("下载记录无效")
    this.db.prepare("DELETE FROM downloads WHERE id=?").run(id)
  }

  getDownload(id: number): BrowserDownloadEntry | undefined {
    if (!Number.isSafeInteger(id)) return
    return this.db.prepare("SELECT * FROM downloads WHERE id=?").get(id) as BrowserDownloadEntry | undefined
  }

  /** Closes close. */
  close() {
    this.db.close()
  }
}
