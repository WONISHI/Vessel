import type { GitCommitItem } from "@vessel/type"

export const HEAD_LABEL = "HEAD · 当前检出"
export const isHeadCommit = (commit: GitCommitItem) => commit.refs.some(ref => ref === "HEAD" || ref.startsWith("HEAD -> "))
