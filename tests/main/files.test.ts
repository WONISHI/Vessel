import { afterEach, expect, it, vi } from "vitest"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hashSource } from "@main/files/project-text-edits"
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events")
  return { app: new EventEmitter(), ipcMain: { handle: vi.fn(), removeHandler: vi.fn() } }
})
import { ipcMain } from "electron"
import { FilesModule, saveTextFileContent, readTextFileContent, createWorkspaceEntry, mutateWorkspaceFile } from "@main/modules/files/index.module"
const directories: string[] = []
afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })))
  vi.clearAllMocks()
})
it("reads UTF-8 content and rejects invalid, missing and directory paths", async () => {
  const directory = await mkdtemp(join(tmpdir(), "vessel-files-"))
  directories.push(directory)
  const path = join(directory, "中文.md")
  await writeFile(path, "# 标题\n\n内容 😀", "utf8")
  await expect(readTextFileContent(path)).resolves.toBe("# 标题\n\n内容 😀")
  await expect(readTextFileContent("relative.md")).rejects.toThrow("绝对路径")
  await expect(readTextFileContent(directory)).rejects.toThrow("普通文件")
  await expect(readTextFileContent(join(directory, "missing.md"))).rejects.toThrow()
})
it("registers the reader once and removes it on disposal", () => {
  const module = new FilesModule()
  module.activate()
  const registrations = vi.mocked(ipcMain.handle).mock.calls.length
  module.activate()
  expect(ipcMain.handle).toHaveBeenCalledTimes(registrations)
  expect(ipcMain.handle).toHaveBeenCalledWith("file:readContent", expect.any(Function))
  expect(ipcMain.handle).toHaveBeenCalledWith("code:project-language", expect.any(Function))
  expect(ipcMain.handle).toHaveBeenCalledWith("code:apply-project-edits", expect.any(Function))
  module.dispose()
  expect(ipcMain.removeHandler).toHaveBeenCalledWith("file:readContent")
  expect(ipcMain.removeHandler).toHaveBeenCalledWith("code:project-language")
  expect(ipcMain.removeHandler).toHaveBeenCalledWith("code:apply-project-edits")
})

it("serializes a project edit with pending and subsequent ordinary saves", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-edit-order-"))
  directories.push(root)
  const path = join(root, "source.ts")
  await writeFile(path, "first on disk")
  const files = new FilesModule()
  files.activate()
  try {
    const apply = vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === "code:apply-project-edits")![1]
    const pendingSave = saveTextFileContent(path, "from editor")
    const projectEdit = apply({} as Electron.IpcMainInvokeEvent, root, [{ path, content: "after project edit", beforeHash: hashSource("from editor"), diskHash: hashSource("first on disk") }])
    const laterSave = saveTextFileContent(path, "last from editor")
    await Promise.all([pendingSave, projectEdit, laterSave])
    await expect(readTextFileContent(path)).resolves.toBe("last from editor")
  } finally { files.dispose() }
})

it("creates entries within the workspace without overwriting existing files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "vessel-create-"))
  directories.push(directory)
  const folder = await createWorkspaceEntry(directory, directory, "notes", "directory")
  const file = await createWorkspaceEntry(directory, folder.path, "note.md", "file")
  expect(await readTextFileContent(file.path)).toBe("")
  const hidden = await createWorkspaceEntry(directory, directory, ".env", "file")
  expect(hidden.name).toBe(".env")
  await writeFile(hidden.path, "fixture")
  await expect(createWorkspaceEntry(directory, directory, ".env", "file")).rejects.toThrow("已存在")
  expect(await readTextFileContent(hidden.path)).toBe("fixture")
  await expect(createWorkspaceEntry(directory, folder.path, "note.md", "file")).rejects.toThrow()
  await expect(createWorkspaceEntry(directory, directory, "../escape", "file")).rejects.toThrow()
  await expect(createWorkspaceEntry(folder.path, directory, "escape.md", "file")).rejects.toThrow()
})

it("renames a file without overwriting a destination or escaping the workspace", async () => {
  const directory = await mkdtemp(join(tmpdir(), "vessel-rename-"))
  directories.push(directory)
  const source = join(directory, "source.md")
  await writeFile(source, "content")
  await writeFile(join(directory, "exists.md"), "keep")
  await expect(mutateWorkspaceFile(directory, source, "exists.md")).rejects.toThrow()
  const next = await mutateWorkspaceFile(directory, source, "renamed.md")
  expect(await readTextFileContent(next)).toBe("content")
  await expect(readTextFileContent(source)).rejects.toThrow()
  await expect(mutateWorkspaceFile(directory, next, "../escape")).rejects.toThrow()
})

it("renames a directory with its contents and rejects an existing destination", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-folder-"))
  directories.push(root)
  const folder = await createWorkspaceEntry(root, root, "before", "directory")
  await createWorkspaceEntry(root, folder.path, "note.md", "file")
  await createWorkspaceEntry(root, root, "exists", "directory")
  await expect(mutateWorkspaceFile(root, folder.path, "exists")).rejects.toThrow("已存在")
  const next = await mutateWorkspaceFile(root, folder.path, "after")
  expect(await readTextFileContent(join(next, "note.md"))).toBe("")
  await expect(mutateWorkspaceFile(root, root, "renamed-root")).rejects.toThrow()
})

it("persists Markdown edits in order and waits for pending saves before reloading", async () => {
  const directory = await mkdtemp(join(tmpdir(), "vessel-save-"))
  directories.push(directory)
  const path = join(directory, "note.md")
  await writeFile(path, "old")
  const first = saveTextFileContent(path, "first")
  const last = saveTextFileContent(path, "---\ntitle: 标题\n---\n[[目录/文件]]\n修改后的内容")
  expect(first).toBe(last)
  await expect(readTextFileContent(path)).resolves.toBe("---\ntitle: 标题\n---\n[[目录/文件]]\n修改后的内容")
  await Promise.all([first, last])
  await expect(saveTextFileContent(directory, "bad")).rejects.toThrow("普通文件")
  await expect(saveTextFileContent("relative.md", "bad")).rejects.toThrow()
})
