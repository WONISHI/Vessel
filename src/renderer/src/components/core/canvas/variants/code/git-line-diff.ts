import { DefaultLinesDiffComputer } from "monaco-editor/esm/vs/editor/common/diff/defaultLinesDiffComputer/defaultLinesDiffComputer.js"

export type GitLineChange = {
  originalStart: number
  originalEnd: number
  modifiedStart: number
  modifiedEnd: number
  kind: "added" | "modified" | "deleted"
}
export type GitDiffRequest = { id: number; version: number; original: string; modified: string }
export type GitDiffResponse = { id: number; version: number; changes: GitLineChange[] }

const computer = new DefaultLinesDiffComputer()

/** Monaco's own bounded diff algorithm runs in a shared background worker. */
export function computeGitLineChanges(original: string, modified: string): GitLineChange[] {
  if (original === modified || original.length + modified.length > 2_000_000) return []
  const before = original.split(/\r\n|\r|\n/), after = modified.split(/\r\n|\r|\n/)
  if (before.length + after.length > 100_000) return []
  if (!original || !modified) return [{ originalStart: 1, originalEnd: original ? before.length + 1 : 1, modifiedStart: 1, modifiedEnd: modified ? after.length + 1 : 1, kind: original ? "deleted" : "added" }]
  const result = computer.computeDiff(before, after, { ignoreTrimWhitespace: false, maxComputationTimeMs: 150, computeMoves: false })
  if (result.hitTimeout) return []
  return result.changes.map(change => ({
    originalStart: change.original.startLineNumber, originalEnd: change.original.endLineNumberExclusive,
    modifiedStart: change.modified.startLineNumber, modifiedEnd: change.modified.endLineNumberExclusive,
    kind: change.original.startLineNumber === change.original.endLineNumberExclusive ? "added" : change.modified.startLineNumber === change.modified.endLineNumberExclusive ? "deleted" : "modified"
  }))
}
