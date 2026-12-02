import { EventEmitter } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it, vi } from "vitest"
import { clipboardHelperPath } from "../../src/main/clipboard/native-helper"

const mock = vi.hoisted(() => ({
  spawn: vi.fn(), formats: vi.fn((): string[] => []), text: vi.fn(() => ""), image: vi.fn(),
  add: vi.fn(() => 1), close: vi.fn(), register: vi.fn(() => true), unregister: vi.fn()
}))
vi.mock("node:child_process", () => ({ spawn: mock.spawn, execFile: vi.fn() }))
vi.mock("node:fs", async (original) => ({ ...await original<typeof import("node:fs")>(), existsSync: () => true }))
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events")
  return { app: Object.assign(new EventEmitter(), { isPackaged: true }), BrowserWindow: {}, clipboard: { availableFormats: mock.formats, readText: mock.text, readImage: mock.image }, globalShortcut: { register: mock.register, unregister: mock.unregister }, nativeImage: {}, screen: {} }
})
vi.mock("../../src/main/clipboard/history", () => ({ ClipboardHistory: class {
  groups() { return [] }
  list() { return [] }
  count() { return 0 }
  add = mock.add
  close = mock.close
}, clipboardTextKind: () => "text", MAX_CAPTURE_BYTES: 16_000_000 }))

let dispose: (() => void) | undefined
const directories: string[] = []
afterEach(() => { dispose?.(); dispose = undefined; vi.useRealTimers(); directories.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })) })

it("resolves the physical executable in a packaged ASAR without changing development paths", () => {
  expect(clipboardHelperPath("/Applications/Vessel.app/Contents/Resources/app.asar/out/main", true)).toBe("/Applications/Vessel.app/Contents/Resources/app.asar.unpacked/out/main/vessel-clipboard")
  expect(clipboardHelperPath("/project/out/main", false)).toBe("/project/out/main/vessel-clipboard")
  expect(clipboardHelperPath("/path/app.asar.unpacked/out/main", true)).toBe("/path/app.asar.unpacked/out/main/vessel-clipboard")
})

it.each(["synchronous", "asynchronous"])("falls back to polling after a %s native spawn failure and releases resources", async (failure) => {
  vi.useFakeTimers()
  vi.spyOn(console, "warn").mockImplementation(() => { /* Expected native startup failure. */ })
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill: vi.fn() })
  mock.spawn.mockImplementation(() => { if (failure === "synchronous") throw Object.assign(new Error("spawn ENOTDIR"), { code: "ENOTDIR" }); return child })
  const directory = mkdtempSync(join(tmpdir(), "vessel-clipboard-startup-"))
  directories.push(directory)
  const { startClipboardHistory } = await import("../../src/main/clipboard/service")
  const service = startClipboardHistory({ directory, helperPath: "/test/vessel-clipboard" })
  dispose = service.dispose
  if (failure === "asynchronous") child.emit("error", new Error("spawn EACCES"))
  expect(service.state().total).toBe(0)
  expect(mock.formats).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(2000)
  expect(mock.formats).toHaveBeenCalledTimes(3)
  service.dispose()
  vi.advanceTimersByTime(2000)
  expect(mock.formats).toHaveBeenCalledTimes(3)
  expect(mock.close).toHaveBeenCalledTimes(1)
  expect(mock.unregister).toHaveBeenCalledTimes(1)
})

it.skipIf(process.platform !== "darwin").each(["text", "image"])("refreshes re-copied %s on native events and deduplicates passive reads", async (kind) => {
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill: vi.fn() })
  mock.spawn.mockReturnValue(child)
  mock.formats.mockReturnValue(kind === "image" ? ["image/png"] : ["text/plain"])
  mock.text.mockReturnValue(kind === "text" ? "copied text" : "")
  mock.image.mockReturnValue({
    isEmpty: () => false, getSize: () => ({ width: 1, height: 1 }), toPNG: () => Buffer.from("png"),
    resize: () => ({ toJPEG: () => Buffer.from("thumbnail") })
  })
  const directory = mkdtempSync(join(tmpdir(), "vessel-clipboard-repeat-"))
  directories.push(directory)
  const { startClipboardHistory } = await import("../../src/main/clipboard/service")
  const service = startClipboardHistory({ directory, helperPath: "/test/vessel-clipboard", registerShortcut: false })
  dispose = service.dispose
  const reportCopy = () => child.stdout.emit("data", Buffer.from('{"files":[]}\n'))
  reportCopy()
  service.capture()
  expect(mock.add).toHaveBeenCalledTimes(1)
  reportCopy()
  expect(mock.add).toHaveBeenCalledTimes(2)
  expect(mock.add).toHaveBeenLastCalledWith(expect.objectContaining({ kind }))
  mock.formats.mockReturnValue(["org.nspasteboard.ConcealedType"])
  reportCopy()
  expect(mock.add).toHaveBeenCalledTimes(2)
})
