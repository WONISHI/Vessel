import { realpath } from "node:fs/promises"
import { dirname, isAbsolute, relative, sep } from "node:path"
import { runGit } from "./git-service"

/** Read HEAD only; the editor supplies the working buffer, including unsaved edits. */
export async function getFileBaseline(root: string, file: string): Promise<string | null> {
  if (!isAbsolute(root) || !isAbsolute(file)) throw new Error("Git 文件路径无效")
  const [base, path] = await Promise.all([realpath(root), realpath(file)])
  const local = relative(base, path)
  if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local) || local.split(sep).includes(".git")) throw new Error("文件必须位于当前项目内")
  const repository = await runGit(["rev-parse", "--show-toplevel"], dirname(path))
  if (repository.exitCode !== 0) return null
  const cwd = repository.stdout.trim()
  const name = relative(cwd, path).split(sep).join("/")
  const head = await runGit(["show", `HEAD:${name}`], cwd)
  if (head.exitCode === 0) return head.stdout.includes("\0") || head.stdout.length > 2_000_000 ? null : head.stdout
  // Missing from HEAD includes untracked files and staged additions in an unborn repository.
  const listed = await runGit(["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", `:(literal)${name}`], cwd)
  return listed.exitCode === 0 && listed.stdout.split("\0").includes(name) ? "" : null
}
