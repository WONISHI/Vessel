import { useCallback } from "react"
import { OriginalGitGraphView } from "@/components/git-graph/original-view"
import type { GitPageModel } from "@/pages/git/hooks/use-git-page"

/** The Git page and project tab embed the same complete original Webview. */
export function GitHistoryList({ g }: { g: GitPageModel }) {
  const viewScm = useCallback(() => g.setActiveTab("status"), [g.setActiveTab])
  return <OriginalGitGraphView key={g.repoPath} root={g.repoPath} onViewScm={viewScm}
    focusCommit={{ hash: g.commits[g.selectedCommitIndex]?.hash, nonce: g.historyFocusNonce }} />
}
