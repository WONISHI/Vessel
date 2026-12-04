import { realpath } from "node:fs/promises"
import { basename, dirname, isAbsolute, relative, sep } from "node:path"
import { runCancellableGit } from "./cancellable-git"
import { runGit } from "./git-service"
import type { GitFileBlame, GitLineBlame } from "@vessel/type/git"

async function blamePath(root: string, file: string, content: string) {
  if (typeof root !== "string" || typeof file !== "string" || !isAbsolute(root) || !isAbsolute(file) || typeof content !== "string") throw new Error("行提交查询参数无效")
  const [base, path] = await Promise.all([realpath(root), realpath(file)])
  const local = relative(base, path)
  if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error("文件必须位于当前项目内")
  return path
}

/** One buffer snapshot supplies every cursor line; commit messages are fetched in one batch. */
export async function getFileBlame(root: string, file: string, content: string, signal?: AbortSignal): Promise<GitFileBlame | null> {
  const path = await blamePath(root, file, content)
  if (content.length > 2_000_000 || content.split(/\r\n|\r|\n/).length > 100_000) return null
  const execute = signal ? (args: string[], cwd: string, input?: string) => runCancellableGit(args, cwd, signal, "提交信息查询已取消", input) : runGit
  const result = await execute(["blame", "--incremental", "--contents", "-", "--", basename(path)], dirname(path), content)
  if (result.exitCode !== 0) return null
  const commits: GitLineBlame[] = [], ranges: GitFileBlame["ranges"] = [], indices = new Map<string, number>()
  let commit: GitLineBlame | undefined
  for (const line of result.stdout.split("\n")) {
    const header = /^([a-f0-9]{40,64}) \d+ (\d+) (\d+)$/.exec(line)
    if (header) {
      const hash = header[1]
      let index = indices.get(hash)
      if (index === undefined) {
        index = commits.length
        indices.set(hash, index)
        const uncommitted = /^0+$/.test(hash)
        commits.push({ hash, author: uncommitted ? "你" : "", email: "", timestamp: 0, message: uncommitted ? "尚未提交的修改" : "", uncommitted })
      }
      commit = commits[index]
      ranges.push({ start: Number(header[2]), count: Number(header[3]), commit: index })
    } else if (commit && !commit.uncommitted) {
      if (line.startsWith("author ")) commit.author = line.slice(7)
      else if (line.startsWith("author-mail ")) commit.email = line.slice(12).replace(/^<|>$/g, "")
      else if (line.startsWith("author-time ")) commit.timestamp = Number(line.slice(12)) * 1000
      else if (line.startsWith("summary ")) commit.message = line.slice(8)
    }
  }
  const hashes = commits.filter(value => !value.uncommitted).map(value => value.hash)
  if (hashes.length) {
    const messages = await execute(["log", "--no-walk=unsorted", "--format=%H%x00%B%x00", "--stdin"], dirname(path), hashes.join("\n") + "\n")
    if (messages.exitCode === 0) {
      const parts = messages.stdout.split("\0")
      for (let i = 0; i + 1 < parts.length; i += 2) {
        const index = indices.get(parts[i].trim())
        if (index !== undefined) commits[index].message = parts[i + 1].trim()
      }
    }
  }
  return { commits, ranges: ranges.sort((a, b) => a.start - b.start) }
}

/** Blame the editor buffer, so inserted lines and unsaved edits cannot inherit stale attribution. */
export async function getLineBlame(root: string, file: string, line: number, content: string, signal?: AbortSignal): Promise<GitLineBlame | null> {
  if (!Number.isSafeInteger(line) || line < 1) throw new Error("行提交查询参数无效")
  const path = await blamePath(root, file, content)
  const execute = signal ? (args: string[], cwd: string, input?: string) => runCancellableGit(args, cwd, signal, "提交信息查询已取消", input) : runGit
  const result = await execute(["blame", "--line-porcelain", "-L", `${line},${line}`, "--contents", "-", "--", basename(path)], dirname(path), content)
  if (result.exitCode !== 0) return null // Non-repository, untracked or unavailable history.
  const lines = result.stdout.split("\n")
  const hash = lines[0]?.split(" ")[0]
  if (!hash || !/^[a-f0-9]{40,64}$/.test(hash)) return null
  if (/^0+$/.test(hash)) return { hash, author: "你", email: "", timestamp: 0, message: "尚未提交的修改", uncommitted: true }
  const field = (key: string) => lines.find(value => value.startsWith(`${key} `))?.slice(key.length + 1) ?? ""
  const detail = await execute(["show", "-s", "--format=%B", hash, "--"], dirname(path))
  return { hash, author: field("author"), email: field("author-mail").replace(/^<|>$/g, ""), timestamp: Number(field("author-time")) * 1000, message: detail.exitCode === 0 ? detail.stdout.trim() : field("summary"), uncommitted: false }
}
