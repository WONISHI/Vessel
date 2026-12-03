import { afterEach, expect, it, vi } from "vitest"
import type { ContentMatch } from "@vessel/type"
import { replaceSearchResults, searchReplacementChanges } from "@/pages/search/replace-search-results"

const state = vi.hoisted(() => ({ model: undefined as any }))
vi.mock("@/components/core/canvas/variants/code/monaco", () => ({ monaco: {
  Uri: { file: (path: string) => path }, editor: { getModel: (path: string) => path.endsWith("open.vue") ? state.model : undefined, EditorOption: { readOnly: 1 } }
} }))
afterEach(() => { state.model = undefined; vi.restoreAllMocks() })
const match = (text: string, line = 1, column = 1, path = "/project/file.md"): ContentMatch => ({ path, relativePath: path.split("/").pop()!, text, line, column, ranges: [{ start: 0, end: text.length }] })

it("replaces only returned occurrences, preserving CRLF, Unicode, literal dollars and empty replacement", () => {
  const before = "中文 needle needle\r\nneedle\r\n"
  expect(searchReplacementChanges(before, [match("needle", 1, 4), match("needle", 2)], "$1", "needle", false, false)).toEqual([
    { start: 3, length: 6, text: "$1" }, { start: 18, length: 6, text: "$1" }
  ])
  expect(searchReplacementChanges("needle", [match("needle")], "", "needle", false, false)[0].text).toBe("")
  expect(() => searchReplacementChanges("changed", [match("needle")], "new", "needle", false, false)).toThrow("重新搜索")
})

it("expands regular expression groups, whole matches, dollars and newlines using the original context", () => {
  expect(searchReplacementChanges("one=12 two=34", [match("12", 1, 5), match("34", 1, 12)], "$<n>:$1:$$:$&\\n", "(?<n>\\d+)", true, false).map(change => change.text)).toEqual(["12:12:$:12\n", "34:34:$:34\n"])
})

it("commits closed files and current editor content together, then refreshes the open model", async () => {
  let value = "needle local draft"
  state.model = {
    getValue: () => value, getEOL: () => "\n", getVersionId: () => 1, isDisposed: () => false,
    getFullModelRange: () => ({}), pushStackElement: vi.fn(),
    pushEditOperations: (_before: unknown, edits: { text: string }[]) => { value = edits[0].text }
  }
  const replace = vi.fn().mockResolvedValue(undefined)
  window.electronAPI = { readContent: vi.fn(async (path: string) => path.endsWith("open.vue") ? "needle disk" : "\uFEFFneedle"), replaceSearchContent: replace } as any
  const changed = vi.fn()
  window.addEventListener("vessel:files-changed", changed)
  try {
    await replaceSearchResults("/project", [["/project/open.vue", [match("needle", 1, 1, "/project/open.vue")]], ["/project/file.md", [match("needle")]]], "new", "needle", false, false)
    expect(replace).toHaveBeenCalledWith("/project", [
      expect.objectContaining({ path: "/project/open.vue", content: "new local draft", beforeHash: expect.stringMatching(/^[a-f0-9]{64}$/), diskHash: expect.stringMatching(/^[a-f0-9]{64}$/) }),
      expect.objectContaining({ path: "/project/file.md", content: "\uFEFFnew" })
    ])
    expect(value).toBe("new local draft")
    expect(changed).toHaveBeenCalledOnce()
  } finally { window.removeEventListener("vessel:files-changed", changed) }
})
