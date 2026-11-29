import { mkdir, readdir, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runCancellableGit } from "./cancellable-git"

export interface RemoteBranches {
  branches: string[]
  /** Branch the remote HEAD points at, when it can be told. */
  head?: string
}

const hasControl = (value: string) => [...value].some((char) => char.charCodeAt(0) < 32)
const URL_PATTERN = /^(?:https?:\/\/|ssh:\/\/|git:\/\/|file:\/\/|[\w.-]+@[\w.-]+:)/i

/** Rejects anything that could be read as a Git option or contains whitespace/control characters. */
export function validateRepositoryUrl(value: unknown): string {
  const url = typeof value === "string" ? value.trim() : ""
  if (!url) throw new Error("请输入仓库地址")
  if (url.startsWith("-") || /\s/.test(url) || hasControl(url) || url.length > 2048 || !URL_PATTERN.test(url)) throw new Error("仓库地址无效，请输入 http(s) 或 ssh 地址")
  return url
}

/** `https://host/group/Project.git` and `git@host:group/Project.git` both become `Project`. */
export function repositoryFolderName(url: string): string {
  const last = url.replace(/[/\\]+$/, "").split(/[/:]/).pop() ?? ""
  const name = last.replace(/\.git$/i, "").replace(/[^\w.-]/g, "_").replace(/^\.+/, "")
  return name || "repository"
}

/** Parses `git ls-remote --symref` output restricted to HEAD and branch heads. */
export function parseRemoteBranches(output: string): RemoteBranches {
  const branches: string[] = []
  let head: string | undefined
  for (const line of output.split("\n")) {
    const symbolic = line.match(/^ref:\s+refs\/heads\/(\S+)\s+HEAD$/)
    if (symbolic) { head = symbolic[1]; continue }
    const ref = line.match(/^[0-9a-f]{40,64}\s+refs\/heads\/(\S+)$/)
    if (ref) branches.push(ref[1])
  }
  return { branches, head: head && branches.includes(head) ? head : undefined }
}

const friendly = (stderr: string, fallback: string) => {
  const text = stderr.replace(/^(?:fatal|error):\s*/gim, "").trim()
  return text.split("\n").filter(Boolean).slice(-2).join(" ") || fallback
}

/** Asks the remote for its branches without cloning; credentials go through the shared askpass flow. */
export async function listRemoteBranches(value: unknown): Promise<RemoteBranches> {
  const url = validateRepositoryUrl(value)
  const result = await runCancellableGit(["ls-remote", "--symref", "--", url, "HEAD", "refs/heads/*"], tmpdir(), AbortSignal.timeout(60_000))
  if (result.exitCode !== 0) throw new Error(friendly(result.stderr, "无法连接到仓库"))
  return parseRemoteBranches(result.stdout)
}

/** Clones into `<parent>/<repo name>` and returns that path; refuses to touch an existing non-empty folder. */
export async function cloneRepository(value: unknown, parentValue: unknown, branchValue?: unknown): Promise<string> {
  const url = validateRepositoryUrl(value)
  const parent = typeof parentValue === "string" ? parentValue : ""
  if (!parent || !(await stat(parent).then(info => info.isDirectory(), () => false))) throw new Error("请选择有效的存放文件夹")
  const branch = typeof branchValue === "string" && branchValue ? branchValue : undefined
  if (branch && (branch.startsWith("-") || /\s|\.\./.test(branch) || hasControl(branch))) throw new Error("分支名称无效")
  const target = join(parent, repositoryFolderName(url))
  if (await stat(target).then(() => true, () => false)) {
    if (!(await stat(target)).isDirectory() || (await readdir(target)).length) throw new Error(`目标文件夹已存在且不为空：${target}`)
  } else await mkdir(target)
  const args = ["clone", ...(branch ? ["--branch", branch] : []), "--", url, target]
  const result = await runCancellableGit(args, parent, AbortSignal.timeout(60 * 60_000))
  if (result.exitCode !== 0) throw new Error(friendly(result.stderr, "克隆失败"))
  return target
}
