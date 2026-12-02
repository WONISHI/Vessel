import type { GitCommitItem } from "@vessel/type"
/**
 * Git 页独立保存的当前仓库路径和仓库列表。
 */
export const GIT_CURRENT_REPO_KEY = "vessel:git-current-repo"
export const GIT_REPOSITORIES_KEY = "vessel:git-repositories"
export type GitRepository = { name: string; path: string }

export function parseGitRepositories(saved: unknown): GitRepository[] {
  return Array.isArray(saved) ? saved.filter((item): item is GitRepository => typeof item?.path === "string" && !!item.path && typeof item?.name === "string") : []
}

export function getSavedGitRepositories(): GitRepository[] {
  try {
    return parseGitRepositories(JSON.parse(localStorage.getItem(GIT_REPOSITORIES_KEY) || "[]"))
  } catch { return [] }
}

/** Writes the selection to device storage and keeps the current window's read cache warm. */
export function persistGitRepoPath(path: string): void {
  void window.electronAPI?.localState?.set(GIT_CURRENT_REPO_KEY, path).catch(error => console.error("保存当前 Git 仓库失败", error))
  cacheGitRepoPath(path)
}

export function cacheGitRepoPath(path: string): void {
  try {
    if (path) localStorage.setItem(GIT_CURRENT_REPO_KEY, path)
    else localStorage.removeItem(GIT_CURRENT_REPO_KEY)
  } catch { /* Storage may be unavailable; the current selection remains usable. */ }
}

/**
 * 只恢复在 Git 页面明确添加过的仓库，不从工作区或资源库选取默认值。
 */
export function getInitialRepoPath(): string {
  try {
    const saved = localStorage.getItem(GIT_CURRENT_REPO_KEY)
    if (saved && getSavedGitRepositories().some(item => item.path === saved)) return saved
  } catch { /* Start without a repository when the saved selection cannot be read. */ }

  return ""
}

/** Performs the clean git error message operation. */
export function cleanGitErrorMessage(e: any): string {
  if (!e) return "未知错误"
  const msg = typeof e === "string" ? e : e.message || String(e)
  return msg
    .replace(/^Error invoking remote method '[^']+':\s*/, "")
    .replace(/^Error:\s*/, "")
    .trim()
}

/** Finds the history-row index whose decorated refs tip-match this branch name. */
export function findCommitIndexForBranch(commits: GitCommitItem[], branch: string): number {
  if (!branch) return -1
  const headRef = `HEAD -> ${branch}`
  return commits.findIndex((commit) =>
    commit.refs.some((ref) => ref === branch || ref === headRef)
  )
}
