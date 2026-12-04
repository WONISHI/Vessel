import { generatePicsumImage, exportPicsumImages } from "./picsum"
import { registerJsonSharing } from "@main/sharing/json-sharing"
import { readWorkspaceGraph, cancelWorkspaceGraph, disposeWorkspaceGraphs, watchGraphOwner } from "@main/workspace/graph-service"
import { canOpenInDefaultBrowser } from "../../../shared/browser-preview"
import { fileURLToPath } from "node:url"
import { listAttachments } from "./attachment-library"
import { generalSettings } from "@main/settings/settings"
import { createImageResource } from "./image-resource"
import { restoreWorkspaceTabs } from "@main/files/restore-tabs"
import { registerSourceInspector, disposeSourceInspector } from "@main/source-inspector"
import { openProjectInEditor } from "@main/files/open-project-editor"
import { shareFilesToWechat } from "./share-wechat"
import { disposeCodeDefinitions, getCodeDefinitions } from "@main/diagnostics/code-definitions"
import { disposeCodeDiagnostics, getCodeDiagnostics, getProjectDiagnostics, getProjectLanguage } from "@main/diagnostics/code-diagnostics"
import { writeProjectEdits } from "@main/files/project-text-edits"
import { formatCodeFile, formatVueFile } from "@main/files/vue-formatting"
import { BaseModule } from "@main/modules/base/index"
import { copyImage } from "@main/modules/files/copy-image"
import { readImageFile } from "@main/modules/files/image-file"
import { collectMarkdownImages, readObsidianImage, resolveObsidianImageFile } from "@main/modules/files/obsidian-image"
import { attachmentDirectory, saveObsidianImage } from "@main/modules/files/save-obsidian-image"
import { transferWorkspaceFiles } from "@main/modules/files/transfer-workspace-files"
import { copyWorkspaceFiles, pasteWorkspaceFiles, readClipboardFiles } from "./clipboard-files"
import { readWikiLink } from "@main/modules/files/wiki-link"
import { app, clipboard, ipcMain, shell } from "electron"
import { execFile } from "node:child_process"
import { link, lstat, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, sep } from "node:path"

type WriteBatch = { content: string; done: Promise<void> }
const pendingWrites = new Map<string, WriteBatch>()
const queuedWrites = new Map<string, WriteBatch>()
let projectWrite: Promise<void> | undefined

/** Drain accepted editor saves before a refactor, and queue new saves after it. */
async function applyProjectEdits(root: unknown, edits: unknown, search = false): Promise<void> {
  while (projectWrite) await projectWrite.catch(() => {})
  const pending = [...pendingWrites.values()].map(({ done }) => done)
  const write = Promise.allSettled(pending).then(() => writeProjectEdits(root, edits, search))
  projectWrite = write
  try { await write } finally { if (projectWrite === write) projectWrite = undefined }
}

/** Share the result of the latest queued write with all edits it supersedes. */
export function saveTextFileContent(path: unknown, content: unknown): Promise<void> {
  if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0") || typeof content !== "string") {
    return Promise.reject(new TypeError("文件路径或内容无效"))
  }
  if (projectWrite) return projectWrite.catch(() => {}).then(() => saveTextFileContent(path, content))
  const queued = queuedWrites.get(path)
  if (queued) {
    queued.content = content
    return queued.done
  }

  const previous = pendingWrites.get(path)?.done
  const done = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
    // A fixed batching window also makes progress while the user keeps typing.
    await new Promise<void>((resolve) => setTimeout(resolve, 150))
    queuedWrites.delete(path)
    if (!(await stat(path)).isFile()) throw new Error("只能保存普通文件")
    await writeFile(path, batch.content, "utf8")
  })
  const batch: WriteBatch = { content, done }
  pendingWrites.set(path, batch)
  queuedWrites.set(path, batch)
  const cleanup = () => {
    if (pendingWrites.get(path) === batch) pendingWrites.delete(path)
  }
  void done.then(cleanup, cleanup)
  return done
}

/** Let accepted writes settle before Electron tears down the main process. */
export function drainTextFileWrites(): Promise<void> | undefined {
  if (!pendingWrites.size && !projectWrite) return undefined
  return (async () => {
    while (pendingWrites.size || projectWrite) await Promise.allSettled([...pendingWrites.values()].map(({ done }) => done).concat(projectWrite ?? []))
  })()
}

/**
 * 读取本地文本文件，为 Markdown、JSON 编辑器提供 UTF-8 内容。
 * @param path 文件的绝对路径。
 * @returns 文件原始文本，不进行 JSON 解析或 Markdown 转换。
 * @throws 路径非法、不是普通文件或读取失败时抛出错误。
 */
export async function readTextFileContent(path: unknown): Promise<string> {
  if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0")) {
    throw new TypeError("文件路径必须为有效的绝对路径")
  }
  while (projectWrite) await projectWrite.catch(() => {})
  while (pendingWrites.has(path)) await pendingWrites.get(path)?.done
  const info = await stat(path)
  if (!info.isFile()) throw new Error("只能读取普通文件")
  return readFile(path, "utf8")
}

/** 在工作区内创建单个节点，拒绝越界路径、符号链接逃逸和覆盖已有文件。 */
export async function createWorkspaceEntry(root: string, parent: string, name: string, kind: "file" | "directory") {
  if (!isAbsolute(root) || !isAbsolute(parent) || !name.trim() || /[\\/\0]/.test(name) || name === "." || name === "..") throw new Error("名称或路径无效")
  if (kind !== "file" && kind !== "directory") throw new Error("节点类型无效")
  const base = await realpath(root)
  const directory = await realpath(parent)
  const offset = relative(base, directory)
  if (offset === ".." || offset.startsWith(".." + sep) || isAbsolute(offset)) throw new Error("只能在当前工作区创建")
  const path = join(directory, name)
  try {
    if (kind === "directory") await mkdir(path)
    else await writeFile(path, "", { flag: "wx" })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`“${name}”已存在，请使用其他名称`)
    throw error
  }
  return { name, path, type: kind }
}

/** 修改工作区普通文件；删除移入系统废纸篓，重命名禁止覆盖。 */
export async function mutateWorkspaceFile(root: string, path: string, name?: string) {
  const base = await realpath(root)
  const source = await realpath(path)
  const offset = relative(base, source)
  if (!offset || offset === ".." || offset.startsWith(".." + sep) || isAbsolute(offset) || (!(await stat(source)).isFile() && !(await stat(source)).isDirectory())) throw new Error("只能操作工作区内的普通文件")
  for (const [pendingPath, batch] of pendingWrites) {
    const pendingOffset = relative(source, pendingPath)
    if (pendingPath === path || (!isAbsolute(pendingOffset) && pendingOffset !== ".." && !pendingOffset.startsWith(".." + sep))) await batch.done
  }
  if (name === undefined) {
    await shell.trashItem(source)
    return ""
  }
  if (!name.trim() || /[\\/\0]/.test(name) || name === "." || name === "..") throw new Error("文件名无效")
  const target = join(dirname(source), name)
  if (target === source) return target
  if ((await stat(source)).isDirectory()) {
    const exists = await lstat(target).then(
      () => true,
      (error) => {
        if (error.code === "ENOENT") return false
        throw error
      }
    )
    if (exists) throw new Error("目标名称已存在")
    await rename(source, target)
    return target
  }
  await link(source, target)
  try {
    await unlink(source)
  } catch (error) {
    await unlink(target)
    throw error
  }
  return target
}

/** 将文件读取能力接入主进程生命周期，避免窗口重建时重复注册 IPC。 */
export class FilesModule extends BaseModule {
  private disposeJsonSharing?: () => void
  /** Handles activate events. */
  protected onActivate(): void {
    this.disposeJsonSharing = registerJsonSharing()
    registerSourceInspector()
    ipcMain.handle("code:definitions", (_event, request) => getCodeDefinitions(request))
    ipcMain.handle("code:diagnostics", (_event, path, content) => getCodeDiagnostics(path, content))
    ipcMain.handle("code:project-diagnostics", (_event, request) => getProjectDiagnostics(request))
    ipcMain.handle("code:project-language", (_event, request) => getProjectLanguage(request))
    ipcMain.handle("code:apply-project-edits", (_event, root, edits) => applyProjectEdits(root, edits))
    ipcMain.handle("search:replace", (_event, root, edits) => applyProjectEdits(root, edits, true))
    ipcMain.handle("code:format-vue", (_event, path, source, options) => formatVueFile(path, source, options))
    ipcMain.handle("code:format-file", (_event, path, source, options) => formatCodeFile(path, source, options))
    ipcMain.handle("workspace:restoreTabs", (_event, root: string, paths: string[]) => restoreWorkspaceTabs(root, paths))
    ipcMain.handle("workspace:openInEditor", (_event, root: unknown, filePath?: unknown) => openProjectInEditor(root, filePath))
    ipcMain.handle("workspace:revealFile", async (_event, root: string, path: string) => {
      const base = await realpath(root),
        source = await realpath(path),
        offset = relative(base, source)
      if (offset === ".." || offset.startsWith(".." + sep) || isAbsolute(offset)) throw new Error("路径不在工作区")
      shell.showItemInFolder(source)
    })
    ipcMain.handle("obsidian:readWikiLink", (_event, root, target) => readWikiLink(root, target))
    ipcMain.handle("image:clipboard", () => {
      const image = clipboard.readImage()
      if (image.isEmpty()) return null
      const data = image.toPNG()
      if (data.length > 30_000_000) throw new Error("剪贴板图片超过 30 MB")
      return `data:image/png;base64,${data.toString("base64")}`
    })
    ipcMain.handle("file:share-wechat", (_event, root: string, paths: string[]) => shareFilesToWechat(root, paths))
    ipcMain.handle("image:picsum", (_event, options) => generatePicsumImage(options))
    ipcMain.handle("image:picsum-export", (event, images) => exportPicsumImages(event.sender, images))
    ipcMain.handle("image:copy", (_event, source) => copyImage(source))
    ipcMain.handle("image:readFile", (_event, root, path) => readImageFile(root, path))
    ipcMain.handle("attachments:moveImage", async (_event, root: string, path: string) => {
      const { attachmentLibraryEnabled, attachmentFolders } = generalSettings()
      if (!attachmentLibraryEnabled) throw new Error("请先开启附件库")
      const first = attachmentFolders?.[0]
      if (!first) throw new Error("请先配置附件库的首个目录")
      const base = await realpath(root)
      const source = await realpath(path)
      const offset = relative(base, source)
      if (!offset || offset === ".." || offset.startsWith(".." + sep) || isAbsolute(offset) ||
          !/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(source) || !(await stat(source)).isFile()) {
        throw new Error("请选择工作区内的图片文件")
      }
      const destination = await attachmentDirectory(base, [first])
      const [moved] = await transferWorkspaceFiles(base, [source], destination, false)
      return moved?.target ?? source
    })
    ipcMain.handle("attachments:list", (_event, root: string) => {
      const settings = generalSettings()
      return settings.attachmentLibraryEnabled ? listAttachments(root, settings.attachmentFolders ?? []) : []
    })
    ipcMain.handle("obsidian:saveImage", (_event, root, documentPath, source) => {
      const { attachmentLibraryEnabled, attachmentFolders } = generalSettings()
      return saveObsidianImage(root, documentPath, source, attachmentLibraryEnabled ? attachmentFolders ?? [] : undefined)
    })
    ipcMain.handle("obsidian:prepareDeleteImage", async (_event, root: string, documentPath: string, reference: string) => {
      const path = await resolveObsidianImageFile(root, documentPath, reference)
      if (path === await realpath(documentPath)) throw new Error("不能删除当前文档")
      return path
    })
    ipcMain.handle("obsidian:deleteImage", async (_event, root: string, documentPath: string, reference: string, confirmedPath: string) => {
      const path = await resolveObsidianImageFile(root, documentPath, reference)
      if (path === await realpath(documentPath)) throw new Error("不能删除当前文档")
      // The renderer confirmed this exact file; recheck canonical workspace containment before deleting.
      if (path !== confirmedPath) throw new Error("图片路径已变化，请重试")
      await unlink(path)
      return true
    })
    ipcMain.handle("obsidian:resolveImage", async (_event, root: string, documentPath: string, reference: string) => {
      const image = await resolveObsidianImageFile(root, documentPath, reference)
      // Preserve the workspace's logical root so file-tree IDs also match symlinked vaults.
      return join(root, relative(await realpath(root), image))
    })
    ipcMain.handle("obsidian:imageResource", (_event, root: string, documentPath: string, reference: string) => createImageResource(root, documentPath, reference))
    ipcMain.handle("obsidian:collectImages", (_event, root: string, documentPath: string) => collectMarkdownImages(root, documentPath))
    ipcMain.handle("obsidian:readImage", (_event, root, documentPath, reference) => readObsidianImage(root, documentPath, reference))
    ipcMain.handle("workspace:transferFiles", (_event, root, paths, destination, external, duplicate) => transferWorkspaceFiles(root, paths, destination, external, duplicate === true))
    ipcMain.handle("workspace:clipboardFiles", () => readClipboardFiles())
    ipcMain.handle("workspace:copyFiles", (_event, root, paths) => copyWorkspaceFiles(root, paths))
    ipcMain.handle("workspace:pasteFiles", (_event, root, destination) => pasteWorkspaceFiles(root, destination))
    ipcMain.handle("workspace:mutateFile", (_event, root, path, name) => mutateWorkspaceFile(root, path, name))
    ipcMain.handle("workspace:graph", (event, root: unknown, requestId?: string) => {
      watchGraphOwner(event.sender)
      return readWorkspaceGraph(event.sender.id, root, (graph) => {
        if (!event.sender.isDestroyed()) event.sender.send("workspace:graph-progress", { root, requestId, graph })
      })
    })
    ipcMain.handle("workspace:graph-cancel", (event) => cancelWorkspaceGraph(event.sender.id))
    ipcMain.handle("workspace:createEntry", (_event, root, parent, name, kind) => createWorkspaceEntry(root, parent, name, kind))
    ipcMain.handle("link:openExternal", async (_event, href: string) => {
      const url = new URL(href)
      if (url.protocol === "file:") {
        const file = fileURLToPath(url)
        if (!canOpenInDefaultBrowser(file)) throw new Error("仅支持打开浏览器可预览的文件类型")
        // Route through the default browser, not the file type's own handler (TextEdit, Preview, ...).
        const browser = await app.getApplicationInfoForProtocol("https://").catch(() => null)
        if (browser?.path && process.platform !== "linux") {
          const [command, args] = process.platform === "darwin" ? ["open", ["-a", browser.path, file]] : [browser.path, [file]]
          const opened = await new Promise<boolean>((resolve) => execFile(command, args, (error) => resolve(!error)))
          if (opened) return
        }
        const error = await shell.openPath(file)
        if (error) throw new Error(error)
        return
      }
      if (!["https:", "http:", "mailto:"].includes(url.protocol)) throw new Error("不支持的链接协议")
      await shell.openExternal(url.href)
    })
    ipcMain.handle("file:saveContent", (_event, path: unknown, content: unknown) => saveTextFileContent(path, content))
    ipcMain.handle("file:readContent", (_event, path: unknown) => readTextFileContent(path))
  }

  /** Handles dispose events. */
  protected onDispose(): void {
    this.disposeJsonSharing?.()
    this.disposeJsonSharing = undefined
    disposeWorkspaceGraphs()
    ipcMain.removeHandler("workspace:graph")
    ipcMain.removeHandler("workspace:graph-cancel")
    disposeSourceInspector()
    ipcMain.removeHandler("code:definitions")
    disposeCodeDefinitions()
    ipcMain.removeHandler("code:diagnostics")
    ipcMain.removeHandler("code:project-diagnostics")
    ipcMain.removeHandler("code:project-language")
    ipcMain.removeHandler("code:apply-project-edits")
    ipcMain.removeHandler("search:replace")
    ipcMain.removeHandler("code:format-vue")
    ipcMain.removeHandler("code:format-file")
    disposeCodeDiagnostics()
    ipcMain.removeHandler("workspace:restoreTabs")
    ipcMain.removeHandler("workspace:openInEditor")
    ipcMain.removeHandler("workspace:revealFile")
    ipcMain.removeHandler("obsidian:readWikiLink")
    ipcMain.removeHandler("file:share-wechat")
    ipcMain.removeHandler("image:picsum")
    ipcMain.removeHandler("image:picsum-export")
    ipcMain.removeHandler("image:copy")
    ipcMain.removeHandler("image:readFile")
    ipcMain.removeHandler("obsidian:readImage")
    ipcMain.removeHandler("obsidian:imageResource")
    ipcMain.removeHandler("obsidian:resolveImage")
    ipcMain.removeHandler("attachments:moveImage")
    ipcMain.removeHandler("attachments:list")
    ipcMain.removeHandler("obsidian:saveImage")
    ipcMain.removeHandler("workspace:transferFiles")
    ipcMain.removeHandler("workspace:clipboardFiles")
    ipcMain.removeHandler("workspace:copyFiles")
    ipcMain.removeHandler("workspace:pasteFiles")
    ipcMain.removeHandler("workspace:mutateFile")
    ipcMain.removeHandler("file:readContent")
    ipcMain.removeHandler("file:saveContent")
    ipcMain.removeHandler("workspace:createEntry")
    ipcMain.removeHandler("link:openExternal")
  }
}
