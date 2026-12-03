import { isAbsolute, relative, resolve, sep } from "node:path"
import { runGit } from "./git-service"
import type { GitFileHistoryCommit, GitFileHistoryResult } from "@vessel/type/git"

/** NUL-delimited metadata and numstat keep Unicode, tabs, newlines and renamed paths intact. */
function parseHistory(output: string): GitFileHistoryCommit[] {
  const tokens = output.split("\0")
  const commits: GitFileHistoryCommit[] = []
  let current: GitFileHistoryCommit | undefined
  for (let index = 0; index < tokens.length; index++) {
    if (tokens[index] === "" && /^[a-f0-9]{40,64}$/.test(tokens[index + 1] || "")) {
      const [hash, parents, author, email, seconds, message] = tokens.slice(index + 1, index + 7)
      const timestamp = Number(seconds) * 1000
      current = { hash, shortHash: hash.slice(0, 7), parents: parents.split(" ").filter(Boolean), author, email, timestamp, date: new Date(timestamp).toLocaleString("zh-CN"), message, refs: [], path: "", additions: 0, deletions: 0 }
      commits.push(current)
      index += 6
      continue
    }
    const stat = tokens[index].replace(/^\n+/, "").match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/)
    if (!current || !stat) continue
    let path = stat[3]
    if (!path) {
      current.oldPath = tokens[++index]
      path = tokens[++index]
    }
    current.path = path
    if (stat[1] === "-" || stat[2] === "-") {
      current.additions = current.deletions = null
    } else if (current.additions !== null && current.deletions !== null) {
      current.additions += Number(stat[1])
      current.deletions += Number(stat[2])
    }
  }
  return commits
}

/** Follow a single exact file through renames on HEAD; page the entire history, not the UI's loaded log. */
export async function getFileHistory(cwd: string, file: string, limit = 100, skip = 0): Promise<GitFileHistoryResult> {
  if (!isAbsolute(cwd) || typeof file !== "string" || !file || file.includes("\0") || !Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(skip) || skip < 0) throw new Error("文件历史查询参数无效")
  const path = relative(resolve(cwd), resolve(cwd, file))
  if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error("文件必须位于当前项目内")
  const head = await runGit(["rev-parse", "--verify", "--quiet", "HEAD"], cwd)
  if (head.exitCode !== 0) return { commits: [], hasMore: false }
  const count = Math.min(limit, 200)
  const result = await runGit([
    "log", "--follow", "--date-order", "--find-renames", "--diff-merges=first-parent", "--root", "--relative",
    // --skip can skip the rename transition before --follow has resolved the old path.
    "--no-ext-diff", "--no-textconv", "--no-color", "--numstat", "-z", `--max-count=${skip + count + 1}`,
    "--format=%x00%H%x00%P%x00%an%x00%ae%x00%ct%x00%s%x00", "HEAD", "--", `:(literal)${path.split(sep).join("/")}`
  ], cwd)
  if (result.exitCode !== 0) throw new Error(result.stderr || "读取文件提交历史失败")
  const commits = parseHistory(result.stdout)
  return { commits: commits.slice(skip, skip + count).map(commit => ({ ...commit, path: commit.path || path.split(sep).join("/") })), hasMore: commits.length > skip + count }
}
