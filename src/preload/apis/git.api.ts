import type { GitFetchOptions, GitPullOptions, GitPushInfo, GitPushSelection, GitRepositorySettings, GitTagOptions, GitSearchOptions, GitSearchResult } from "@vessel/type/git"
import type { GitCommitDetail, GitCommitItem, GitDiffResult, GitStatusResult, GitStashPopResult, GitStashEntry, GitStashDetail } from "@vessel/type"
import { ipcRenderer } from "electron"
import type { OriginalGraphBootstrap, OriginalGraphRequest, OriginalGraphResult } from "../../shared/original-git-graph"

export const gitAPI = {
  onOriginalGraphChanged: (root: string, callback: () => void) => {
    let closed = false, subscription: string | undefined
    const listener = (_event: Electron.IpcRendererEvent, changedRoot: string) => { if (changedRoot === root) callback() }
    ipcRenderer.on("git:graph-changed", listener)
    void ipcRenderer.invoke("git:graph-subscribe", root).then(id => { if (closed) void ipcRenderer.invoke("git:graph-unsubscribe", id); else subscription = id }).catch(error => console.warn("Git Graph 文件监听失败", error))
    return () => { closed = true; ipcRenderer.removeListener("git:graph-changed", listener); if (subscription) void ipcRenderer.invoke("git:graph-unsubscribe", subscription) }
  },
  originalGraphBootstrap: (root: string): Promise<OriginalGraphBootstrap> => ipcRenderer.invoke("git:graph-bootstrap", root),
  originalGraphRequest: (root: string, message: OriginalGraphRequest): Promise<OriginalGraphResult> => ipcRenderer.invoke("git:graph-request", root, message),
  getFileHistory: (root: string, file: string, limit?: number, skip?: number): Promise<import("@vessel/type/git").GitFileHistoryResult> => ipcRenderer.invoke("git:file-history", root, file, limit, skip),
  getLineBlame: (root: string, file: string, line: number, content: string, requestId?: string): Promise<import("@vessel/type/git").GitLineBlame | null> => ipcRenderer.invoke("git:line-blame", root, file, line, content, requestId),
  getFileBlame: (root: string, file: string, content: string, requestId?: string): Promise<import("@vessel/type/git").GitFileBlame | null> => ipcRenderer.invoke("git:file-blame", root, file, content, requestId),
  cancelBlame: (requestId: string): Promise<void> => ipcRenderer.invoke("git:cancel-blame", requestId),
  getFileBaseline: (root: string, file: string): Promise<string | null> => ipcRenderer.invoke("git:file-baseline", root, file),
  lsRemote: (url: string): Promise<{ branches: string[]; head?: string }> => ipcRenderer.invoke("git:ls-remote", url),
  cloneRepository: (url: string, parent: string, branch?: string): Promise<string> => ipcRenderer.invoke("git:clone", url, parent, branch),
  pickCloneDirectory: (): Promise<string | null> => ipcRenderer.invoke("git:pick-directory", "选择克隆项目的存放文件夹"),
  pickRepositoryDirectory: (): Promise<string | null> => ipcRenderer.invoke("git:pick-directory", "选择仓库所在文件夹"),
  onAuthWarning: (callback: (message: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => callback(message)
    ipcRenderer.on("git:auth-warning", listener)
    return () => { ipcRenderer.removeListener("git:auth-warning", listener) }
  },
  onAuthRequest: (callback: (request: { id: string; host: string; password: boolean }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: { id: string; host: string; password: boolean }) => callback(request)
    ipcRenderer.on("git:auth-request", listener)
    return () => { ipcRenderer.removeListener("git:auth-request", listener) }
  },
  onAuthDismiss: (callback: (id: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, id: string) => callback(id)
    ipcRenderer.on("git:auth-dismiss", listener)
    return () => { ipcRenderer.removeListener("git:auth-dismiss", listener) }
  },
  respondAuth: (id: string, answer: string | null) => ipcRenderer.send("git:auth-response", id, answer),
  getPushInfo: (cwd: string): Promise<GitPushInfo> => ipcRenderer.invoke("git:push-info", cwd),
  pushSelection: (cwd: string, selection: GitPushSelection, operationId?: string): Promise<{ output: string }> => ipcRenderer.invoke("git:push-selection", cwd, selection, operationId),
  cancelPush: (cwd: string, operationId: string): Promise<boolean> => ipcRenderer.invoke("git:cancel-push", cwd, operationId),
  searchCommits: (cwd: string, options: GitSearchOptions): Promise<GitSearchResult> => ipcRenderer.invoke("git:search", cwd, options),
  getRepositorySettings: (cwd: string): Promise<GitRepositorySettings> => ipcRenderer.invoke("git:repository-settings", cwd),
  saveRepositorySettings: (cwd: string, settings: GitRepositorySettings): Promise<void> => ipcRenderer.invoke("git:save-repository-settings", cwd, settings),
  getGitDecorations: (cwd: string): Promise<{ entries: { path: string; code: "M" | "A" | "U" | "D" | "C" | "R" }[] } | null> => ipcRenderer.invoke("git:decorations", cwd),

  /** Checks whether repo. */
  isRepo: (cwd: string): Promise<boolean> => ipcRenderer.invoke("git:is-repo", cwd),

  /** Initializes init. */
  init: (cwd: string): Promise<void> => ipcRenderer.invoke("git:init", cwd),

  /** Returns status. */
  getStatus: (cwd: string): Promise<GitStatusResult> => ipcRenderer.invoke("git:status", cwd),

  /** Returns branches. */
  getBranches: (cwd: string): Promise<{ local: string[]; remote: string[]; current: string }> => ipcRenderer.invoke("git:branches", cwd),

  /** Returns log. */
  getLog: (cwd: string, maxCount?: number, skip?: number, allBranches?: boolean): Promise<GitCommitItem[]> => ipcRenderer.invoke("git:log", cwd, maxCount, skip, allBranches),

  /** Counts commits in repository history. */
  getLogCount: (cwd: string, allBranches?: boolean): Promise<number> => ipcRenderer.invoke("git:log-count", cwd, allBranches),

  /** Counts commits in remote branches. */
  getRemoteLogCount: (cwd: string, allBranches?: boolean, upstream?: string): Promise<number> => ipcRenderer.invoke("git:remote-log-count", cwd, allBranches, upstream),

  /** Returns commit detail. */
  getCommitDetail: (cwd: string, hash: string): Promise<GitCommitDetail> => ipcRenderer.invoke("git:commit-detail", cwd, hash),

  /** Returns diff. */
  getDiff: (cwd: string, filePath: string, staged?: boolean, commitHash?: string): Promise<GitDiffResult> => ipcRenderer.invoke("git:diff", cwd, filePath, staged, commitHash),

  /** Performs the stage operation. */
  stage: (cwd: string, files: string[]): Promise<void> => ipcRenderer.invoke("git:stage", cwd, files),

  /** Performs the unstage operation. */
  unstage: (cwd: string, files: string[]): Promise<void> => ipcRenderer.invoke("git:unstage", cwd, files),

  /** Performs the stage all operation. */
  stageAll: (cwd: string): Promise<void> => ipcRenderer.invoke("git:stage-all", cwd),

  /** Performs the unstage all operation. */
  unstageAll: (cwd: string): Promise<void> => ipcRenderer.invoke("git:unstage-all", cwd),

  /** Performs the discard operation. */
  discard: (cwd: string, files: string[], isUntracked?: boolean): Promise<void> => ipcRenderer.invoke("git:discard", cwd, files, isUntracked),

  /** Performs the commit operation. */
  commit: (cwd: string, message: string, amend?: boolean): Promise<void> => ipcRenderer.invoke("git:commit", cwd, message, amend),

  /** Performs the checkout operation. */
  checkout: (cwd: string, branch: string): Promise<void> => ipcRenderer.invoke("git:checkout", cwd, branch),

  /** Creates branch. */
  createBranch: (cwd: string, name: string, startPoint?: string, checkout?: boolean): Promise<void> => ipcRenderer.invoke("git:create-branch", cwd, name, startPoint, checkout),

  /** Deletes branch. */
  deleteBranch: (cwd: string, name: string, force?: boolean): Promise<void> => ipcRenderer.invoke("git:delete-branch", cwd, name, force),

  /** Fetches fetch. */
  fetch: (cwd: string, remote?: string, options?: GitFetchOptions): Promise<void> => ipcRenderer.invoke("git:fetch", cwd, remote, options),

  /** Performs the pull operation. */
  pull: (cwd: string, remote?: string, branch?: string, options?: GitPullOptions, operationId?: string): Promise<{ output: string }> => ipcRenderer.invoke("git:pull", cwd, remote, branch, options, operationId),
  cancelPull: (cwd: string, operationId: string): Promise<boolean> => ipcRenderer.invoke("git:cancel-pull", cwd, operationId),

  /** Pushes push. */
  push: (cwd: string, remote?: string, branch?: string, force?: boolean): Promise<{ output: string }> => ipcRenderer.invoke("git:push", cwd, remote, branch, force),

  /** Merges merge. */
  merge: (cwd: string, branch: string): Promise<{ success: boolean; output: string }> => ipcRenderer.invoke("git:merge", cwd, branch),

  /** Returns stashes. */
  getStashes: (cwd: string): Promise<GitStashEntry[]> => ipcRenderer.invoke("git:stashes", cwd),

  /** Performs the stash save operation. */
  stashSave: (cwd: string, message?: string, files?: string[], options?: { keepIndex?: boolean }): Promise<void> => ipcRenderer.invoke("git:stash-save", cwd, message, files, options),

  /** Performs the stash pop operation. */
  stashPop: (cwd: string, index?: number, expectedHash?: string): Promise<GitStashPopResult> => ipcRenderer.invoke("git:stash-pop", cwd, index, expectedHash),

  stashApply: (cwd: string, index?: number, expectedHash?: string): Promise<GitStashPopResult> => ipcRenderer.invoke("git:stash-apply", cwd, index, expectedHash),
  getStashRestoreHistory: (cwd: string): Promise<import("@vessel/type/git").GitStashRestoreRecord[]> => ipcRenderer.invoke("git:stash-restore-history", cwd),
  checkStashContent: (cwd: string, hash: string): Promise<import("@vessel/type/git").GitStashContentCheck> => ipcRenderer.invoke("git:stash-content-check", cwd, hash),
  getStashDetail: (cwd: string, reference: number | string): Promise<GitStashDetail> => ipcRenderer.invoke("git:stash-detail", cwd, reference),
  getStashDiff: (cwd: string, hash: string, filePath: string): Promise<GitDiffResult> => ipcRenderer.invoke("git:stash-diff", cwd, hash, filePath),

  /** Performs the stash drop operation. */
  stashDrop: (cwd: string, index?: number): Promise<void> => ipcRenderer.invoke("git:stash-drop", cwd, index),

  /** Resets reset. */
  reset: (cwd: string, target: string, mode?: "soft" | "mixed" | "hard"): Promise<void> => ipcRenderer.invoke("git:reset", cwd, target, mode),

  /** Performs the revert operation. */
  revert: (cwd: string, hash: string): Promise<void> => ipcRenderer.invoke("git:revert", cwd, hash),

  /** Creates tag. */
  createTag: (cwd: string, tag: string, target?: string, options?: GitTagOptions): Promise<void> => ipcRenderer.invoke("git:create-tag", cwd, tag, target, options),
  getTags: (cwd: string): Promise<string[]> => ipcRenderer.invoke("git:tags", cwd),
  deleteTag: (cwd: string, tag: string): Promise<void> => ipcRenderer.invoke("git:delete-tag", cwd, tag),
  pushTag: (cwd: string, remote: string, tag: string): Promise<void> => ipcRenderer.invoke("git:push-tag", cwd, remote, tag),
  deleteRemoteTag: (cwd: string, remote: string, tag: string): Promise<void> => ipcRenderer.invoke("git:delete-remote-tag", cwd, remote, tag),

  getRemoteWebUrl: (cwd: string): Promise<string> => ipcRenderer.invoke("git:remote-web-url", cwd),

  /** Returns the remote repository URL, prioritizing origin. */
  getRemoteUrl: (cwd: string, remote?: string): Promise<string> => ipcRenderer.invoke("git:remote-url", cwd, remote),

  /** Returns the web URL for viewing a commit in the remote repository. */
  getRemoteCommitUrl: (cwd: string, hash: string, remote?: string): Promise<string> => ipcRenderer.invoke("git:remote-commit-url", cwd, hash, remote),

  /** Returns the list of unpushed commit hashes. */
  getUnpushedCommits: (cwd: string): Promise<string[]> => ipcRenderer.invoke("git:unpushed-commits", cwd)
}
