import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { copyWorkspaceFiles, decodeClipboardFilePaths, pasteWorkspaceFiles, readClipboardFiles } from "@main/modules/files/clipboard-files"

const mock = vi.hoisted(() => ({ formats: new Map<string, Buffer>(), helper: false, exec: vi.fn(), write: vi.fn() }))
vi.mock("electron", () => ({
  app: { isPackaged: true },
  clipboard: {
    availableFormats: () => [...mock.formats.keys()],
    readBuffer: (format: string) => mock.formats.get(format) ?? Buffer.alloc(0),
    writeBuffer: (format: string, data: Buffer) => { mock.formats.clear(); mock.formats.set(format, data); mock.write(format, data) }
  }
}))
vi.mock("node:fs", async (original) => ({ ...await original<typeof import("node:fs")>(), existsSync: () => mock.helper }))
vi.mock("node:child_process", () => ({ execFile: Object.assign(vi.fn(), { [Symbol.for("nodejs.util.promisify.custom")]: mock.exec }) }))

let directory: string
beforeEach(async () => {
  mock.formats.clear(); mock.helper = false; mock.exec.mockReset()
  directory = await mkdtemp(join(tmpdir(), "vessel-file-clipboard-"))
})
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

it("accepts native file URLs and ignores ordinary text, images, comments and web links", async () => {
  mock.formats.set("text/plain", Buffer.from("/tmp/file.txt"))
  mock.formats.set("image/png", Buffer.from("image"))
  expect(await readClipboardFiles()).toEqual([])
  const file = join(directory, "中文 #1.txt")
  mock.formats.set("text/uri-list", Buffer.from(`# comment\r\nhttps://example.com/a\r\n${pathToFileURL(file).href}\r\nfile://%invalid\n`))
  expect(await readClipboardFiles()).toEqual([file])
})

it("decodes Unicode Windows multi-file DROPFILES payloads and rejects truncated headers", () => {
  const header = Buffer.alloc(20)
  header.writeUInt32LE(20, 0); header.writeUInt32LE(1, 16)
  const paths = ["C:\\资料\\报告.docx", "D:\\notes.txt"]
  expect(decodeClipboardFilePaths("CF_HDROP", Buffer.concat([header, Buffer.from(paths.join("\0") + "\0\0", "utf16le")]))).toEqual(paths)
  expect(decodeClipboardFilePaths("CF_HDROP", Buffer.alloc(19))).toEqual([])
  expect(decodeClipboardFilePaths("CF_HDROP", Buffer.alloc(20))).toEqual([])
  header.writeUInt32LE(1000, 0)
  expect(decodeClipboardFilePaths("CF_HDROP", header)).toEqual([])
})

it("reads Linux file lists and deduplicates formats while ignoring a cut hint", async () => {
  const path = join(directory, "copied.txt"), url = pathToFileURL(path).href
  mock.formats.set("text/uri-list", Buffer.from(url))
  mock.formats.set("x-special/gnome-copied-files", Buffer.from(`cut\n${url}\n`))
  expect(await readClipboardFiles()).toEqual([path])
})

it.skipIf(process.platform !== "darwin")("reads every Finder item through the existing native helper", async () => {
  const paths = [join(directory, "one.txt"), join(directory, "two.txt")]
  mock.helper = true
  mock.formats.set("public.file-url", Buffer.from(pathToFileURL(paths[0]).href))
  mock.exec.mockResolvedValue({ stdout: JSON.stringify(paths) })
  expect(await readClipboardFiles()).toEqual(paths)
  expect(mock.exec).toHaveBeenCalledWith(expect.any(String), ["--read-files"], expect.objectContaining({ timeout: 3000 }))
})

it.skipIf(process.platform !== "darwin")("discards a native result if the clipboard changed to text while reading", async () => {
  mock.helper = true
  mock.formats.set("public.file-url", Buffer.from("file:///tmp/old.txt"))
  mock.exec.mockImplementation(async () => {
    mock.formats.clear(); mock.formats.set("text/plain", Buffer.from("new text"))
    return { stdout: '["/tmp/old.txt"]' }
  })
  expect(await readClipboardFiles()).toEqual([])
})

it.skipIf(process.platform !== "darwin")("copies every selected workspace file through the native helper", async () => {
  const paths = [join(directory, "one.txt"), join(directory, "two.txt")]
  await Promise.all(paths.map(path => writeFile(path, "file")))
  mock.helper = true
  mock.exec.mockResolvedValue({ stdout: "" })
  await copyWorkspaceFiles(directory, paths)
  expect(mock.exec).toHaveBeenCalledWith(expect.any(String), ["--write-files", ...await Promise.all(paths.map(path => realpath(path)))], expect.objectContaining({ timeout: 5000 }))
})

it("pastes external files and folders, preserves sources, and creates a copy for name collisions", async () => {
  const root = join(directory, "project"), folder = join(directory, "folder"), source = join(directory, "notes.txt")
  await mkdir(root); await mkdir(folder); await writeFile(join(folder, "child.txt"), "child"); await writeFile(source, "new")
  await writeFile(join(root, "notes.txt"), "existing")
  mock.formats.set("text/uri-list", Buffer.from([source, folder].map(path => pathToFileURL(path).href).join("\r\n")))
  await pasteWorkspaceFiles(root, root)
  expect(await readFile(join(root, "notes.txt"), "utf8")).toBe("existing")
  expect(await readFile(join(root, "notes 副本.txt"), "utf8")).toBe("new")
  expect(await readFile(join(root, "folder", "child.txt"), "utf8")).toBe("child")
  expect(await readFile(source, "utf8")).toBe("new")
  await pasteWorkspaceFiles(root, root)
  expect(await readFile(join(root, "notes 副本 2.txt"), "utf8")).toBe("new")
})

it("rereads the current clipboard at paste time and does not use an older file selection", async () => {
  const root = join(directory, "project"), source = join(directory, "old.txt")
  await mkdir(root); await writeFile(source, "old")
  mock.formats.set("text/uri-list", Buffer.from(pathToFileURL(source).href))
  expect(await readClipboardFiles()).toEqual([source])
  mock.formats.clear(); mock.formats.set("text/plain", Buffer.from("new text"))
  await expect(pasteWorkspaceFiles(root, root)).rejects.toThrow("没有可粘贴的文件")
})

it("writes workspace copies as native file references and validates the entire selection first", async () => {
  const root = join(directory, "project"), source = join(root, "file.txt"), outside = join(directory, "outside.txt")
  await mkdir(root); await writeFile(source, "file"); await writeFile(outside, "outside")
  await symlink(outside, join(root, "escape.txt"))
  await expect(copyWorkspaceFiles(root, [source, outside])).rejects.toThrow("工作区")
  await expect(copyWorkspaceFiles(root, [join(root, "escape.txt")])).rejects.toThrow("工作区")
  expect(mock.write).not.toHaveBeenCalled()
  await copyWorkspaceFiles(root, [source])
  expect(await readClipboardFiles()).toEqual([await realpath(source)])
  const target = join(root, "target")
  await mkdir(target)
  await pasteWorkspaceFiles(root, target)
  expect(await readFile(join(target, "file.txt"), "utf8")).toBe("file")
})
