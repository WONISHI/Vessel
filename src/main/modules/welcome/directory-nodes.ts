import type { Dirent } from "node:fs"
import { realpath, stat } from "node:fs/promises"
import { isAbsolute, join, relative } from "node:path"

/** Names and types come from readdir; timestamps require one extra syscall per entry. */
export async function directoryNodes(directory: string, entries: Dirent[], metadata = true, root = directory) {
  const rootPath = entries.some(entry => entry.isSymbolicLink()) ? await realpath(root) : root
  const basic = (await Promise.all(entries.map(async entry => {
    const path = join(directory, entry.name)
    let directoryEntry = entry.isDirectory()
    if (entry.isSymbolicLink()) {
      try {
        const target = await realpath(path)
        const offset = relative(rootPath, target)
        if (offset === ".." || offset.startsWith("../") || offset.startsWith("..\\") || isAbsolute(offset)) return null
        const info = await stat(path)
        if (!info.isDirectory() && !info.isFile()) return null
        directoryEntry = info.isDirectory()
      } catch { return null }
    }
    return { name: entry.name, path, type: directoryEntry ? "directory" as const : "file" as const }
  }))).filter(node => node !== null)
  if (!metadata) return basic
  const nodes = await Promise.all(basic.map(async node => {
    try {
      const value = await stat(node.path)
      return { ...node, ctime: value.birthtimeMs > 0 ? value.birthtimeMs : value.ctimeMs, mtime: value.mtimeMs }
    } catch { return { ...node, ctime: 0, mtime: 0 } }
  }))
  return nodes.sort((a, b) => Number(b.type === "directory") - Number(a.type === "directory") || b.ctime - a.ctime || a.name.localeCompare(b.name, "zh-CN", { numeric: true }))
}
