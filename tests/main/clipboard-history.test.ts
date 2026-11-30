import { afterEach, expect, it } from "vitest"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ClipboardHistory, clipboardTextKind } from "../../src/main/clipboard/history"
import Database from 'better-sqlite3'

const stores: ClipboardHistory[] = []
const store = (path = ":memory:") => { const value = new ClipboardHistory(path); stores.push(value); return value }
afterEach(() => { stores.splice(0).forEach((value) => value.close()) })

it('upgrades a pre-EcoPaste history in place and preserves the payload and pin', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'vessel-clipboard-upgrade-')), 'history.sqlite')
  const old = new Database(path)
  old.exec(`CREATE TABLE clips (id INTEGER PRIMARY KEY, hash TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
    text TEXT NOT NULL, html TEXT NOT NULL, rtf TEXT NOT NULL, image BLOB, thumbnail TEXT, files TEXT NOT NULL,
    fileFormat TEXT NOT NULL, fileData BLOB, createdAt INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL)`)
  old.prepare('INSERT INTO clips VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(12, 'old-hash', 'text', 'old text', '<b>old text</b>', '', null, null, '[]', '', null, 123, 1, 8)
  old.close()
  const upgraded = store(path)
  expect(upgraded.list()).toMatchObject([{ id: 12, preview: 'old text', pinned: true, favorite: false, note: '' }])
  expect(upgraded.get(12)?.html).toBe('<b>old text</b>')
  upgraded.favorite(12)
  upgraded.annotate(12, 'migrated note')
  expect(upgraded.list({ query: 'migrated note' })).toHaveLength(1)
})

it("classifies text without treating ordinary words or multiline content as links", () => {
  expect(clipboardTextKind("#a18aff")).toBe("color")
  expect(clipboardTextKind("#abcd")).toBe("color")
  expect(clipboardTextKind("rgb(30, 45, 60)")).toBe("color")
  expect(clipboardTextKind("https://example.com/path?q=中文")).toBe("link")
  for (const text of ["red", "#abcd12z", "https://a.test\nmore", "javascript:alert(1)", ":deep(.class) { color: red }"]) expect(clipboardTextKind(text)).toBe("text")
})

it("deduplicates complete payloads, preserves pins and keeps rich text for copying", () => {
  const history = store()
  const original = { kind: "text" as const, text: "hello", html: "<b>hello</b>", rtf: "{\\rtf1 hello}" }
  const first = history.add(original, 1)!
  const second = history.add({ kind: "text", text: "other" }, 2)!
  history.pin(first)
  expect(history.add(original, 3)).toBe(first)
  expect(history.list().map((value) => value.id)).toEqual([first, second])
  expect(history.list()[0].pinned).toBe(true)
  expect(history.get(first)).toMatchObject(original)
  expect(history.add({ ...original, html: "<i>hello</i>" }, 4)).not.toBe(first)
})

it("searches the full text with literal wildcard characters and combines type/pinned filters", () => {
  const history = store()
  const text = "a".repeat(7000) + " 深处的关键词 100% _literal"
  const id = history.add({ kind: "text", text })!
  history.add({ kind: "link", text: "https://example.com" })
  history.pin(id)
  expect(history.list({ query: "深处的关键词", kind: "text", pinnedOnly: true })[0].id).toBe(id)
  expect(history.list({ query: "100% _literal" })).toHaveLength(1)
  expect(history.list({ query: "_no_match" })).toHaveLength(0)
  expect(history.list({ kind: "image" })).toHaveLength(0)
  expect(history.list()[0].preview.length).toBe(6000)
  expect(history.get(id)?.text).toBe(text)
})

it("survives restart and clears only unpinned records", () => {
  const path = join(mkdtempSync(join(tmpdir(), "vessel-clipboard-store-")), "history.sqlite")
  const history = new ClipboardHistory(path)
  const pinned = history.add({ kind: "files", text: "/tmp/a.txt", files: ["/tmp/a.txt", "/tmp/b.txt"], fileFormat: "public.file-url", fileData: Buffer.from("file:///tmp/a.txt") })!
  history.pin(pinned)
  history.add({ kind: "image", text: "", image: Buffer.from([1, 2, 3]), thumbnail: "data:image/jpeg;base64,AQID" })
  history.close()
  const restored = store(path)
  expect(restored.count()).toBe(2)
  expect(restored.get(pinned)?.files).toEqual(["/tmp/a.txt", "/tmp/b.txt"])
  expect(restored.get(pinned)?.fileData).toEqual(Buffer.from("file:///tmp/a.txt"))
  restored.clear()
  expect(restored.list().map((value) => value.id)).toEqual([pinned])
  restored.remove(pinned)
  expect(restored.count()).toBe(0)
})

it("bounds history count and storage while retaining pinned entries", () => {
  const history = store()
  const pinned = history.add({ kind: "text", text: "keep" }, 0)!
  history.pin(pinned)
  for (let index = 1; index <= 205; index++) history.add({ kind: "text", text: `entry ${index}` }, index)
  expect(history.count()).toBe(200)
  expect(history.get(pinned)?.text).toBe("keep")
  expect(history.list({ query: "entry 1" }).some((entry) => entry.preview === "entry 1")).toBe(false)
  expect(history.add({ kind: "image", text: "", image: Buffer.alloc(17 * 1024 * 1024) })).toBeUndefined()
  const image = Buffer.alloc(12 * 1024 * 1024)
  for (let index = 0; index < 7; index++) history.add({ kind: "image", text: `image ${index}`, image }, 300 + index)
  expect(history.list().reduce((total, entry) => total + entry.size, 0)).toBeLessThanOrEqual(64 * 1024 * 1024)
  expect(history.get(pinned)?.text).toBe("keep")
})

it('persists favorites, searchable notes and groups without losing existing rich payloads', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'vessel-clipboard-organize-')), 'history.sqlite')
  const history = new ClipboardHistory(path)
  const id = history.add({ kind: 'text', text: 'existing', html: '<b>existing</b>' })!
  history.createGroup('常用回复')
  history.createGroup('常用回复')
  const group = history.groups()[0]
  history.favorite(id)
  history.annotate(id, '备注 100% _literal', group.id)
  history.close()
  const restored = store(path)
  expect(restored.groups()).toEqual([group])
  expect(restored.list({ favoriteOnly: true, groupId: group.id, query: '100% _literal' })).toMatchObject([{ id, favorite: true, note: '备注 100% _literal', groupId: group.id }])
  expect(restored.get(id)?.html).toBe('<b>existing</b>')
  expect(restored.list({ query: '_missing' })).toHaveLength(0)
  restored.add({ kind: 'text', text: 'unprotected' })
  restored.clear()
  expect(restored.list().map(item => item.id)).toEqual([id])
  restored.removeGroup(group.id)
  expect(restored.groups()).toEqual([])
  expect(restored.list()[0]).toMatchObject({ id, favorite: true, groupId: undefined })
  expect(() => restored.annotate(id, 'note', group.id)).toThrow('分组已不存在')
  expect(() => restored.annotate(id, 'x'.repeat(2001))).toThrow('2000')
  expect(() => restored.createGroup(' ')).toThrow('分组名称')
})

it('retains favorites when automatic history limits are reached', () => {
  const history = store()
  const favorite = history.add({ kind: 'text', text: 'favorite' }, 0)!
  history.favorite(favorite)
  for (let i = 1; i < 205; i++) history.add({ kind: 'text', text: `new ${i}` }, i)
  expect(history.count()).toBe(200)
  expect(history.list({ favoriteOnly: true }).map(item => item.id)).toEqual([favorite])
})
