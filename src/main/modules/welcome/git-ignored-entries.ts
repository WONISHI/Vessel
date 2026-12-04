import type { Dirent } from "node:fs"
import { runGit } from "@main/modules/git/git-service"

/** Check only the directory being opened, with Git handling nested rules and negations. */
export async function filterGitIgnoredEntries(directory: string, entries: Dirent[]): Promise<Dirent[]> {
  if (!entries.length) return entries
  const paths = entries.map(entry => `./${entry.name}${entry.isDirectory() ? "/" : ""}`)
  const result = await runGit(["check-ignore", "--no-index", "--stdin", "-z"], directory, paths.join("\0") + "\0")
  if (result.exitCode !== 0 && result.exitCode !== 1) throw new Error(result.stderr.trim() || "无法读取 Git 忽略规则")
  const ignored = new Set(result.stdout.split("\0"))
  return entries.filter((_entry, index) => !ignored.has(paths[index]))
}
