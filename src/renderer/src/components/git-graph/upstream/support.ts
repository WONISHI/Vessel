// Host helpers for mhutchie/vscode-git-graph's graph.ts. See ./LICENSE.
import type { GitCommitRemote } from "./types"

export const SVG_NAMESPACE = "http://www.w3.org/2000/svg"
export const UNCOMMITTED = "*"
export const ELLIPSIS = "…"
export const abbrevCommit = (hash: string) => hash.slice(0, 8)
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)

/** Same combined local/remote labels as the original view, without its global config. */
export function getBranchLabels(heads: readonly string[], remotes: readonly GitCommitRemote[]) {
  const labels = heads.map(name => ({ name, remotes: [] as string[] }))
  const remaining = remotes.filter(remote => {
    const head = remote.remote && labels.find(label => label.name === remote.name.slice(remote.remote!.length + 1))
    if (!head) return true
    head.remotes.push(remote.remote!)
    return false
  })
  return { heads: labels, remotes: remaining }
}
