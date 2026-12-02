import { expect, it } from "vitest"
import { BrowserHistory } from "@main/browser/browser-history"
import Database from "better-sqlite3"
it("keeps only 30 days, preserves visits and deletes chosen records", () => {
  const history = new BrowserHistory(":memory:")
  const now = Date.now()
  history.add("https://old.test", "old", now - 31 * 86400000)
  const id = history.add("https://current.test", "current", now)!
  history.add("file:///secret", "not a website")
  expect(history.list()).toHaveLength(1)
  history.title(id, "new title")
  expect(history.list()[0].title).toBe("new title")
  history.favicon(id, "https://current.test/icon.png")
  expect(history.list()[0].favicon).toBe("https://current.test/icon.png")
  history.favicon(id, "file:///secret")
  expect(history.list()[0].favicon).toBe("https://current.test/icon.png")
  history.delete(id)
  expect(history.list()).toEqual([])
  history.add("https://current.test", "current")
  history.delete(null)
  expect(history.list()).toEqual([])
  history.close()
})
it("omits tracking redirects and coalesces quick duplicate navigations while keeping later visits", () => {
  const history = new BrowserHistory(":memory:")
  const now = Date.now()
  expect(history.add("https://www.bing.com/ck/a?tracking=1", "redirect", now)).toBeUndefined()
  const first = history.add("https://uviewui.com/components/intro", "介绍", now)
  expect(history.add("https://uviewui.com/components/intro.html", "介绍", now + 1000)).toBe(first)
  expect(history.add("https://uviewui.com/components/intro.html#section", "介绍", now + 2000)).toBe(first)
  expect(history.list()).toHaveLength(1)
  history.add("https://uviewui.com/components/intro.html", "介绍", now + 120000)
  expect(history.list()).toHaveLength(2)
  history.close()
})
it("stores bookmarks without fabricating visits and preserves bookmarks when clearing history", () => {
  const history = new BrowserHistory(":memory:")
  history.setBookmarks([{ url: "https://saved.test/", title: "Saved" }])
  expect(history.list()).toEqual([])
  history.add("https://saved.test/", "Saved")
  expect(history.list()[0].bookmarked).toBe(1)
  history.delete(null)
  history.add("https://saved.test/", "Saved again")
  expect(history.list()[0].bookmarked).toBe(1)
  history.setBookmarks([])
  expect(history.list()[0].bookmarked).toBe(0)
  history.close()
})

it('retains local bookmarks after reopening and includes them in the remote sync snapshot', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { collectLocalTables } = await import('@main/sync/database-sync/local-data')
  const directory = await mkdtemp(join(tmpdir(), 'vessel-bookmark-sync-'))
  const favicon = 'data:image/svg+xml,%3Csvg%2F%3E'
  const items = [{ url: 'https://saved.test/', title: '本地书签', favicon }]
  try {
    const first = new BrowserHistory(join(directory, 'browser-history.sqlite'))
    first.setBookmarks(items)
    first.favicon(first.add(items[0].url, '访问记录')!, favicon)
    first.close()
    const restored = new BrowserHistory(join(directory, 'browser-history.sqlite'))
    try {
      expect(restored.getBookmarks()).toEqual(items)
      expect(restored.list()[0].favicon).toBe(favicon)
      const table = collectLocalTables(directory).find(item => item.database === 'browser-history.sqlite' && item.name === 'bookmarks')!
      expect(table.rows).toHaveLength(1)
      expect(JSON.parse(table.rows[0].value)).toEqual({ url: { type: 'string', value: items[0].url }, title: { type: 'string', value: items[0].title }, favicon: { type: 'string', value: favicon } })
    } finally { restored.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('keeps an icon when a title-only client saves bookmarks and patches only existing rows', () => {
  const history = new BrowserHistory(':memory:')
  try {
    const url = 'https://saved.test/'
    const favicon = 'https://cdn.test/icon.png'
    history.setBookmarks([{ url, title: 'Before', favicon }])
    expect(history.setBookmarks([{ url, title: 'Renamed' }])).toEqual([{ url, title: 'Renamed', favicon }])
    const replacement = 'data:image/svg+xml,%3Csvg%2F%3E'
    expect(history.setBookmarkIcons([{ url, title: 'Stale', favicon: replacement }, { url: 'https://deleted.test/', title: 'Deleted', favicon }])).toEqual([{ url, title: 'Renamed', favicon: replacement }])
    history.add(url, 'Visited')
    expect(history.list()[0].favicon).toBe(replacement)
  } finally { history.close() }
})

it('adds the optional icon column to existing bookmark databases', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const directory = await mkdtemp(join(tmpdir(), 'vessel-bookmark-migration-'))
  const path = join(directory, 'browser-history.sqlite')
  const legacy = new Database(path)
  const saved = { url: 'https://legacy.test/', title: 'Existing bookmark' }
  try {
    legacy.exec('CREATE TABLE bookmarks (url TEXT PRIMARY KEY, title TEXT NOT NULL)')
    legacy.prepare('INSERT INTO bookmarks (url,title) VALUES (?,?)').run(saved.url, saved.title)
    legacy.close()
    const history = new BrowserHistory(path)
    try {
      expect(history.getBookmarks()).toEqual([saved])
      const favicon = 'https://legacy.test/logo.svg'
      expect(history.setBookmarkIcons([{ ...saved, favicon }])).toEqual([{ ...saved, favicon }])
    } finally { history.close() }
  } finally {
    if (legacy.open) legacy.close()
    await rm(directory, { recursive: true, force: true })
  }
})

it("persists download records independently from browsing history", () => {
  const history = new BrowserHistory(":memory:")
  try {
    history.addDownload("/tmp/photo.png", "photo.png", 1234, "download", 100)
    history.addDownload("/tmp/archive.zip", "archive.zip", 5678, "save", 200)
    const entries = history.listDownloads()
    expect(entries.map(entry => entry.name)).toEqual(["archive.zip", "photo.png"])
    expect(history.getDownload(entries[1].id)).toMatchObject({ path: "/tmp/photo.png", size: 1234, source: "download" })
    history.delete(null)
    expect(history.listDownloads()).toHaveLength(2)
    expect(history.getDownload(-1)).toBeUndefined()
  } finally { history.close() }
})

it("retains download history after reopening the database", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const directory = await mkdtemp(join(tmpdir(), "vessel-download-history-"))
  try {
    const path = join(directory, "browser.sqlite")
    const first = new BrowserHistory(path)
    first.addDownload("/tmp/saved.pdf", "saved.pdf", 321, "download")
    first.close()
    const restored = new BrowserHistory(path)
    try { expect(restored.listDownloads()).toEqual([expect.objectContaining({ name: "saved.pdf", path: "/tmp/saved.pdf", size: 321 })]) }
    finally { restored.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it("removes an individual download record without touching the saved file", async () => {
  const { mkdtemp, writeFile, readFile, rm } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const directory = await mkdtemp(join(tmpdir(), "download-remove-"))
  const history = new BrowserHistory(":memory:")
  try {
    const path = join(directory, "saved.txt")
    await writeFile(path, "retained")
    history.addDownload(path, "saved.txt", 8, "save")
    const entry = history.listDownloads()[0]
    history.removeDownload(entry.id)
    expect(history.listDownloads()).toEqual([])
    expect(await readFile(path, "utf8")).toBe("retained")
  } finally { history.close(); await rm(directory, { recursive: true, force: true }) }
})
