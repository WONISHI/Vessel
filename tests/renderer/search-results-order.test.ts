import { expect, it } from "vitest"
import { groupSearchResults } from "@/pages/search/group-search-results"

const match = (relativePath: string, line = 1, column = 1) => ({ path: `/repo/${relativePath}`, relativePath, line, column, text: "match", ranges: [{ start: 0, end: 1 }] })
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
