import { app, clipboard } from "electron"
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { realpath } from "node:fs/promises"
import { isAbsolute, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { promisify } from "node:util"
import { clipboardHelperPath } from "../../clipboard/native-helper"
import { transferWorkspaceFiles } from "./transfer-workspace-files"

const fileFormats = ["public.file-url", "NSFilenamesPboardType", "CF_HDROP", "text/uri-list", "x-special/gnome-copied-files"]

/** Decode native file references only; ordinary text containing a path is not a copied file. */
export function decodeClipboardFilePaths(format: string, data: Buffer): string[] {
  if (format === "CF_HDROP") {
    if (data.length < 20) return []
    const offset = data.readUInt32LE(0)
    if (offset < 20 || offset >= data.length) return []
    return data.subarray(offset).toString(data.readUInt32LE(16) ? "utf16le" : "latin1").split("\0").filter(Boolean)
  }
  if (format === "NSFilenamesPboardType") return [] // Read this property list through the native helper.
  return data.toString("utf8").split(/[\r\n\0]+/).flatMap((value) => {
    try { return value.startsWith("file://") ? [fileURLToPath(value)] : [] }
    catch { return [] }
  })
}

export async function readClipboardFiles(): Promise<string[]> {
  const available = clipboard.availableFormats()
  const snapshots = fileFormats.filter((format) => available.includes(format)).map((format) => ({ format, data: clipboard.readBuffer(format) }))
  if (!snapshots.length) return []
  const helper = clipboardHelperPath(__dirname, app.isPackaged)
  let paths: unknown[] = []
  if (process.platform === "darwin" && existsSync(helper)) {
    // Electron exposes only the first macOS pasteboard item; preserve Finder multi-selection.
    const { stdout } = await promisify(execFile)(helper, ["--read-files"], { timeout: 3000, maxBuffer: 1_000_000 })
    const files: unknown = JSON.parse(stdout)
    if (Array.isArray(files)) paths = files
  } else {
    paths = snapshots.flatMap(({ format, data }) => decodeClipboardFilePaths(format, data))
  }
  // Do not offer stale files if the user copied text while the native helper was running.
  const current = clipboard.availableFormats()
  if (snapshots.some(({ format, data }) => !current.includes(format) || !clipboard.readBuffer(format).equals(data))) return []
  return [...new Set(paths.filter((path): path is string => typeof path === "string" && !path.includes("\0") && isAbsolute(path)))].slice(0, 1000)
}

export async function copyWorkspaceFiles(root: string, paths: string[]): Promise<void> {
  if (!Array.isArray(paths) || !paths.length || paths.length > 1000 || paths.some((path) => typeof path !== "string" || !isAbsolute(path))) throw new Error("请选择需要复制的文件")
  const base = await realpath(root)
  const files = [...new Set(await Promise.all(paths.map(async (path) => {
    const resolved = await realpath(path), offset = relative(base, resolved)
    if (!offset || offset === ".." || offset.startsWith(".." + sep) || isAbsolute(offset)) throw new Error("文件不在当前工作区内")
    return resolved
  })))]
  const helper = clipboardHelperPath(__dirname, app.isPackaged)
  if (process.platform === "darwin" && existsSync(helper)) {
    await promisify(execFile)(helper, ["--write-files", ...files], { timeout: 5000 })
    return
  }
  const urls = files.map((path) => pathToFileURL(path).href)
  if (process.platform === "darwin") {
    if (files.length > 1) throw new Error("文件复制辅助程序不可用，请重启 Vessel 后重试")
    clipboard.writeBuffer("public.file-url", Buffer.from(urls[0]))
  } else if (process.platform === "win32") {
    const header = Buffer.alloc(20)
    header.writeUInt32LE(20, 0); header.writeUInt32LE(1, 16)
    clipboard.writeBuffer("CF_HDROP", Buffer.concat([header, Buffer.from(files.join("\0") + "\0\0", "utf16le")]))
  } else clipboard.writeBuffer("text/uri-list", Buffer.from(urls.join("\r\n") + "\r\n"))
}

export async function pasteWorkspaceFiles(root: string, destination: string) {
  const paths = await readClipboardFiles()
  if (!paths.length) throw new Error("剪贴板中没有可粘贴的文件")
  return transferWorkspaceFiles(root, paths, destination, true, true)
}
