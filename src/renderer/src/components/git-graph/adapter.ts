import type { GitCommitItem, GitStatusResult } from "@vessel/type"
import type { GitCommit } from "./upstream/types"
import { UNCOMMITTED } from "./upstream/support"

/** Branch names do not determine topology. Pass all original parents straight to the engine. */
export function toGraphCommits(commits: readonly GitCommitItem[], remoteBranches: readonly string[] = [], status?: GitStatusResult | null): GitCommit[] {
  const remoteRefs = new Set(remoteBranches.map(ref => ref.replace(/^remotes\//, "")))
  const result = commits.map(commit => {
    const refs = commit.refs.map(ref => ref.replace(/^HEAD -> /, ""))
    const remotes = refs.filter(ref => remoteRefs.has(ref) || ref.startsWith("refs/remotes/"))
      .map(ref => { const name = ref.replace(/^refs\/remotes\//, ""); return { name, remote: name.split("/")[0] } })
    return {
      hash: commit.hash, parents: commit.parents, author: commit.author, email: commit.email,
      date: commit.timestamp / 1000, message: commit.message,
      heads: refs.filter(ref => ref !== "HEAD" && !ref.startsWith("tag:") && !remoteRefs.has(ref) && !ref.startsWith("refs/remotes/"))
        .map(ref => ref.replace(/^refs\/heads\//, "")),
      tags: refs.filter(ref => ref.startsWith("tag:")).map(ref => ({ name: ref.replace(/^tag:\s*(refs\/tags\/)?/, ""), annotated: false })),
      remotes, stash: null
    }
  })
  if (status) {
    const changed = new Set([...status.staged, ...status.unstaged, ...status.untracked, ...status.conflicts].map(file => file.path)).size
    if (changed) result.unshift({ hash: UNCOMMITTED, parents: [findGraphHead(commits) ?? commits[0]?.hash].filter((hash): hash is string => !!hash), author: "*", email: "", date: Date.now() / 1000,
      message: `未提交的更改 (${changed})`, heads: [], tags: [], remotes: [], stash: null })
  }
  return result
}

export function findGraphHead(commits: readonly GitCommitItem[], branch?: string): string | null {
  return commits.find(commit => commit.refs.some(ref => ref === "HEAD" || ref.startsWith("HEAD -> ")))?.hash
    ?? commits.find(commit => branch && commit.refs.includes(branch))?.hash ?? null
}
