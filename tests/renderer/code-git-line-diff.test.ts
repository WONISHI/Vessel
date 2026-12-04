import { expect, it } from "vitest"
import { computeGitLineChanges } from "@/components/core/canvas/variants/code/git-line-diff"

it("uses real Monaco line mappings for additions, edits and deletions", () => {
  expect(computeGitLineChanges("a\nb\nc", "a\nx\nb\nc")).toEqual([{ kind: "added", originalStart: 2, originalEnd: 2, modifiedStart: 2, modifiedEnd: 3 }])
  expect(computeGitLineChanges("a\nb\nc", "a\nchanged\nc")).toEqual([{ kind: "modified", originalStart: 2, originalEnd: 3, modifiedStart: 2, modifiedEnd: 3 }])
  expect(computeGitLineChanges("a\nb\nc", "a\nc")).toEqual([{ kind: "deleted", originalStart: 2, originalEnd: 3, modifiedStart: 2, modifiedEnd: 2 }])
  expect(computeGitLineChanges("old\na\nb", "a\nb")[0]).toMatchObject({ kind: "deleted", modifiedStart: 1, modifiedEnd: 1 })
})

it("handles empty/new files, line endings, whitespace changes and bounded large buffers", () => {
  expect(computeGitLineChanges("", "new\nfile")).toEqual([{ kind: "added", originalStart: 1, originalEnd: 1, modifiedStart: 1, modifiedEnd: 3 }])
  expect(computeGitLineChanges("old\nfile", "")).toEqual([{ kind: "deleted", originalStart: 1, originalEnd: 3, modifiedStart: 1, modifiedEnd: 1 }])
  expect(computeGitLineChanges("a\r\nb", "a\nb")).toEqual([])
  expect(computeGitLineChanges("a\nb", "a\nb")).toEqual([])
  expect(computeGitLineChanges("const x = 1", " const x = 1")[0]?.kind).toBe("modified")
  expect(computeGitLineChanges("a", "b".repeat(2_000_001))).toEqual([])
})
