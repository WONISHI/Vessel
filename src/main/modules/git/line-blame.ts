import { realpath } from "node:fs/promises"
import { basename, dirname, isAbsolute, relative, sep } from "node:path"
import { runGit } from "./git-service"
import type { GitLineBlame } from "@vessel/type/git"

/** Blame the editor buffer, so inserted lines and unsaved edits cannot inherit stale attribution. */
export async function getLineBlame(root: string, file: string, line: number, content: string): Promise<GitLineBlame | null> {
  if (!isAbsolute(root) || !isAbsolute(file) || !Number.isSafeInteger(line) || line < 1 || typeof content !== "string") throw new Error("行提交查询参数无效")
  const [base, path] = await Promise.all([realpath(root), realpath(file)])
  const local = relative(base, path)
  if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error("文件必须位于当前项目内")
  const result = await runGit(["blame", "--line-porcelain", "-L", `${line},${line}`, "--contents", "-", "--", basename(path)], dirname(path), content)
  if (result.exitCode !== 0) return null // Non-repository, untracked or unavailable history.
  const lines = result.stdout.split("\n")
  const hash = lines[0]?.split(" ")[0]
  if (!hash || !/^[a-f0-9]{40,64}$/.test(hash)) return null
  if (/^0+$/.test(hash)) return { hash, author: "你", email: "", timestamp: 0, message: "尚未提交的修改", uncommitted: true }
  const field = (key: string) => lines.find(value => value.startsWith(`${key} `))?.slice(key.length + 1) ?? ""
  const detail = await runGit(["show", "-s", "--format=%B", hash, "--"], dirname(path))
  return { hash, author: field("author"), email: field("author-mail").replace(/^<|>$/g, ""), timestamp: Number(field("author-time")) * 1000, message: detail.exitCode === 0 ? detail.stdout.trim() : field("summary"), uncommitted: false }
}
