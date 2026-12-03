import type { ProjectEditWrite } from "@vessel/type"
import { createHash } from "node:crypto"
import { chmod, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

export const hashSource = (source: string | Buffer) => createHash("sha256").update(source).digest("hex")
const absolute = (path: unknown): path is string => typeof path === "string" && isAbsolute(path) && !path.includes("\0")
const sourceFile = /\.(?:vue|[cm]?[jt]sx?)$/i
const hash = /^[0-9a-f]{64}$/
const ignored = /(?:^|[\\/])(?:node_modules|\.git)(?:[\\/]|$)/
const inside = (root: string, path: string, search = false) => {
  const offset = relative(root, path)
  return !!offset && !isAbsolute(offset) && offset !== ".." && !offset.startsWith(`..${sep}`) && !(search ? /(?:^|[\\/])\.git(?:[\\/]|$)/ : ignored).test(offset)
}

/** Stage every file before writing any. Refuse stale targets and roll back a failed batch. */
export async function writeProjectEdits(root: unknown, value: unknown, search = false): Promise<void> {
  const edits = value as ProjectEditWrite[]
  if (!absolute(root) || !Array.isArray(edits) || !edits.length || (!search && edits.length > 1000) || edits.some(edit => !edit ||
    !absolute(edit.path) || (!search && !sourceFile.test(edit.path)) || typeof edit.content !== "string" || edit.content.includes("\0") ||
    typeof edit.beforeHash !== "string" || !hash.test(edit.beforeHash) || typeof edit.diskHash !== "string" || !hash.test(edit.diskHash))) {
    throw new Error("项目编辑范围或内容无效")
  }
  if (!search && edits.reduce((size, edit) => size + edit.content.length * 2, 0) > 24 * 1024 ** 2) throw new Error("项目编辑内容过多")
  const rootPath = resolve(root)
  const realRoot = await realpath(rootPath)
  if (!(await stat(realRoot)).isDirectory()) throw new Error("请选择项目文件夹")
  const files = new Set<string>()
  const tempDirs: string[] = []
  const preserve = new Set<string>()
  const staged: { path: string; original: string; folder: string; oldHash: string; newHash: string }[] = []
  const committed: typeof staged = []
  try {
    for (const edit of edits) {
      const original = resolve(edit.path)
      if (!inside(rootPath, original, search)) throw new Error("项目编辑只能修改当前项目内的文件")
      const path = await realpath(original)
      const info = await stat(path)
      if (!inside(realRoot, path, search) || (!search && !sourceFile.test(path)) || !info.isFile() || files.has(path)) throw new Error("项目编辑包含无效或重复的目标文件")
      files.add(path)
      const old = await readFile(path)
      if (search && (old.includes(0) || !Buffer.from(old.toString("utf8")).equals(old))) throw new Error(`只能替换 UTF-8 文本文件：${edit.path}`)
      const oldHash = hashSource(old)
      if (oldHash !== edit.beforeHash && oldHash !== edit.diskHash) throw new Error(`文件已变化，请重新生成修改：${edit.path}`)
      const folder = await mkdtemp(join(dirname(path), ".vessel-refactor-"))
      tempDirs.push(folder)
      const mode = info.mode & 0o777
      const originalFile = join(folder, "original")
      const replacement = join(folder, "replacement")
      await writeFile(originalFile, old, { mode })
      await writeFile(replacement, edit.content, { mode })
      await chmod(originalFile, mode)
      await chmod(replacement, mode)
      staged.push({ path, original, folder, oldHash, newHash: hashSource(edit.content) })
    }
    for (const file of staged) {
      if (await realpath(file.original) !== file.path || hashSource(await readFile(file.path)) !== file.oldHash) {
        throw new Error(`文件已变化，请重新生成修改：${file.original}`)
      }
      await rename(join(file.folder, "replacement"), file.path)
      committed.push(file)
    }
  } catch (error) {
    for (const file of committed.reverse()) {
      try {
        if (hashSource(await readFile(file.path)) !== file.newHash) throw new Error("文件已被其他进程修改")
        await rename(join(file.folder, "original"), file.path)
      } catch { preserve.add(file.folder) }
    }
    if (preserve.size) throw new Error(`项目编辑中断，部分原文件备份保留在 ${[...preserve].join("、")}`)
    throw error
  } finally {
    await Promise.allSettled(tempDirs.filter(path => !preserve.has(path)).map(path => rm(path, { recursive: true, force: true })))
  }
}
