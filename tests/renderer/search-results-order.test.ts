import { expect, it } from "vitest"
import { createSearchResultGrouper, groupSearchResults } from "@/pages/search/group-search-results"
import { createSearchRows } from "@/pages/search/search-result-rows"

const match = (relativePath: string, line = 1, column = 1) => ({ path: `/repo/${relativePath}`, relativePath, line, column, text: "match", ranges: [{ start: 0, end: 1 }] })
it("retains row identities through appended and reordered occurrences and collapse changes", () => {
  const group = createSearchResultGrouper(), rows = createSearchRows()
  const first = [match("a.ts", 3)]
  const initial = rows(group(first), new Set())
  const nextGroups = group([...first, match("a.ts", 1)])
  const expanded = rows(nextGroups, new Set())
  expect(expanded[2]).toBe(initial[1])
  expect(new Set(expanded.map(row => row.key)).size).toBe(expanded.length)
  expect(rows(nextGroups, new Set(["/repo/a.ts"]))).toHaveLength(1)
  expect(rows(nextGroups, new Set())).toEqual(expanded)
})
it("incrementally groups batches while retaining unchanged files and handling resets and edited results", () => {
  const group = createSearchResultGrouper()
  const first = [match("a.ts"), match("src/z.ts", 5)]
  const original = group(first)
  const batch = [...first, match("src/z.ts", 2), match("b.ts")]
  const updated = group(batch)
  expect(updated).toEqual(groupSearchResults(batch))
  expect(updated[0][1]).toBe(original[0][1])
  expect(original[1][1]).toHaveLength(1)
  const edited = [match("a.ts", 4), ...batch.slice(1)]
  expect(group(edited)).toEqual(groupSearchResults(edited))
  expect(group([])).toEqual([])
  expect(group([match("x.ts")])).toEqual(groupSearchResults([match("x.ts")]))
})
it("sorts results by path rather than arrival order, with root files first and natural filename ordering", () => {
  const results = [match("docs/topic10.md"), match("src/z/file.ts"), match(".agents/SKILL.md"), match("README.md"), match("AGENTS.md"), match("docs/topic2.md"), match("src/z.ts")]
  const expected = ["AGENTS.md", "README.md", ".agents/SKILL.md", "docs/topic2.md", "docs/topic10.md", "src/z.ts", "src/z/file.ts"]
  expect(groupSearchResults(results).map(([, matches]) => matches[0].relativePath)).toEqual(expected)
  expect(groupSearchResults([...results].reverse()).map(([, matches]) => matches[0].relativePath)).toEqual(expected)
})
it("orders occurrences by line and column without changing the original results", () => {
  const results = [match("file.ts", 10, 9), match("file.ts", 2, 4), match("file.ts", 10, 1)]
  const before = [...results]
  expect(groupSearchResults(results)[0][1].map(item => [item.line, item.column])).toEqual([[2, 4], [10, 1], [10, 9]])
  expect(results).toEqual(before)
})
