export interface GitFileStatus {
  path: string
  status: "M" | "A" | "D" | "R" | "C" | "U" | "?"
  oldPath?: string
  additions?: number
  deletions?: number
}

export interface GitStatusResult {
  isRepo: boolean
  branch: string
  upstream: string
  ahead: number
  behind: number
  staged: GitFileStatus[]
  unstaged: GitFileStatus[]
  untracked: GitFileStatus[]
  conflicts: GitFileStatus[]
  /** Git-generated message while a merge is in progress. */
  mergeMessage?: string
}

export interface GitStashEntry {
  index: number
  name: string
  /** ISO 8601 committer date of the saved stash commit. */
  date: string
  hash?: string
  lastRestore?: Pick<GitStashRestoreRecord, "at" | "outcome" | "branch">
}

export interface GitStashRestoreRecord {
  id: string
  hash: string
  name: string
  index: number
  stashDate: string
  at: string
  branch: string
  action: "apply" | "pop"
  outcome: "applied" | "conflicts"
  conflicts: string[]
  dropped: boolean
  note?: string
}

export interface GitStashContentCheck {
  hash: string
  checkedAt: string
  files: { path: string; state: "same" | "different" | "missing" | "unknown"; reason?: string }[]
}

export interface GitStashFile extends GitFileStatus {
  source: "worktree" | "index" | "untracked"
}

export interface GitStashDetail {
  hash: string
  files: GitStashFile[]
}

export interface GitStashPopResult {
  conflicts: string[]
  dropped: boolean
  output: string
  historyWarning?: string
}

export interface GitCommitItem {
  hash: string
  shortHash: string
  parents: string[]
  author: string
  email: string
  timestamp: number
  date: string
  message: string
  refs: string[]
}

export interface GitCommitDetail {
  hash: string
  parents: string[]
  author: string
  email: string
  date: string
  message: string
  files: { path: string; status: string; additions: number; deletions: number }[]
}

export interface GitFileHistoryCommit extends GitCommitItem {
  /** File path at this commit, relative to the selected repository. */
  path: string
  oldPath?: string
  /** Null for binary changes, whose line counts Git cannot calculate. */
  additions: number | null
  deletions: number | null
}
export interface GitFileHistoryResult { commits: GitFileHistoryCommit[]; hasMore: boolean }

export interface GitDiffResult {
  diff: string
  oldContent?: string
  newContent?: string
}

export interface GitRepositorySettings {
  templateMode: "none" | "default" | "custom"
  template: string
  remotes: { name: string; url: string }[]
  signCommits: boolean
  signingKey: string
  useGlobalIdentity: boolean
  userName: string
  userEmail: string
  globalName: string
  globalEmail: string
  ignore: string
}

export interface GitTagOptions {
  force?: boolean
  lightweight?: boolean
  sign?: boolean
  message?: string
}

export interface GitSearchOptions {
  query: string
  field: "message" | "sha" | "branch" | "file" | "author"
  from?: string
  to?: string
  skip?: number
  limit?: number
}
export interface GitSearchResult { commits: GitCommitItem[]; hasMore: boolean }
export type GitPushInfo = {
  remotes: { name: string; url: string }[]
  branches: { name: string; current: boolean; upstreamRemote: string; upstreamBranch: string }[]
  remoteBranches: string[]
}
export type GitPushSelection = {
  remote: string
  branches: { local: string; remote: string; track: boolean }[]
  tags: boolean
}
export type GitPullOptions = { commit: boolean; log: boolean; noFastForward: boolean; rebase: boolean }
export type GitPullSelection = { remote: string; branch: string; options: GitPullOptions }

export type GitFetchOptions = { all: boolean; prune: boolean; tags: boolean; background?: boolean }
export type GitFetchSelection = GitFetchOptions & { remote: string }
export interface GitLineBlame {
  hash: string
  author: string
  email: string
  timestamp: number
  message: string
  uncommitted: boolean
}

export interface GitFileBlame {
  commits: GitLineBlame[]
  ranges: { start: number; count: number; commit: number }[]
}

