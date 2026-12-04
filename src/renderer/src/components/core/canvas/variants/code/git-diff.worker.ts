import { computeGitLineChanges, type GitDiffRequest, type GitDiffResponse } from "./git-line-diff"

self.onmessage = ({ data }: MessageEvent<GitDiffRequest>) => {
  let changes: GitDiffResponse["changes"] = []
  try { changes = computeGitLineChanges(data.original, data.modified) } catch { /* Unavailable diffs must not paint misleading changes. */ }
  self.postMessage({ id: data.id, version: data.version, changes } satisfies GitDiffResponse)
}
