import { afterEach, expect, it, vi } from "vitest"
import type { editor } from "monaco-editor"
import { clearEditorSearchHighlights, registerEditorSearchHighlights, setEditorSearchHighlights } from "@/pages/search/editor-search-highlights"

const owner = Symbol("test-search")
const subscriptions: { dispose(): void }[] = []
afterEach(() => { clearEditorSearchHighlights(owner); subscriptions.splice(0).forEach(subscription => subscription.dispose()); vi.useRealTimers() })

function codeEditor() {
  let text = "needle needle\nNEEDLE"
  let changed = () => {}
  let replaced = () => {}
  let decorations: editor.IModelDeltaDecoration[] = []
  const findMatches = vi.fn((query: string, _scope: unknown, regex: boolean, caseSensitive: boolean) => {
    const pattern = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), caseSensitive ? "g" : "gi")
    return text.split("\n").flatMap((line, index) => [...line.matchAll(pattern)].map(match => ({ range: { startLineNumber: index + 1, endLineNumber: index + 1, startColumn: match.index! + 1, endColumn: match.index! + 1 + match[0].length } })))
  })
  const disposeContent = vi.fn(), disposeModel = vi.fn()
  const code = {
    getModel: () => ({ isDisposed: () => false, getFullModelRange: () => ({}), findMatches }),
    createDecorationsCollection: () => ({ clear: () => { decorations = [] }, set: (value: editor.IModelDeltaDecoration[]) => { decorations = value } }),
    onDidChangeModelContent: (listener: () => void) => { changed = listener; return { dispose: disposeContent } },
    onDidChangeModel: (listener: () => void) => { replaced = listener; return { dispose: disposeModel } }
  } as unknown as editor.IStandaloneCodeEditor
  return { code, findMatches, disposeContent, disposeModel, decorations: () => decorations, edit: (value: string) => { text = value; changed() }, replace: () => replaced() }
}

const search = { query: "needle", regex: false, caseSensitive: false, wholeWord: false, paths: new Set(["/project/file.vue"]) }

it("highlights every occurrence in an already open or subsequently opened editor without changing its Find query", () => {
  const first = codeEditor()
  subscriptions.push(registerEditorSearchHighlights(first.code, "/project/file.vue"))
  expect(first.decorations()).toHaveLength(0)
  setEditorSearchHighlights(owner, search)
  expect(first.decorations().map(item => item.range.startColumn)).toEqual([1, 8, 1])
  const second = codeEditor()
  subscriptions.push(registerEditorSearchHighlights(second.code, "/project/file.vue"))
  expect(second.decorations()).toHaveLength(3)
  setEditorSearchHighlights(owner, { ...search, selected: { path: "/project/file.vue", line: 1, column: 8 } })
  expect(first.findMatches).toHaveBeenCalledOnce()
  expect(first.decorations().map(item => item.options.className)).toEqual(["findMatch", "currentFindMatch", "findMatch"])
  setEditorSearchHighlights(owner, { ...search, caseSensitive: true, wholeWord: true, regex: true })
  expect(first.decorations()).toHaveLength(2)
  expect(first.findMatches).toHaveBeenLastCalledWith("needle", {}, true, true, expect.any(String), false, 20000)
})

it("refreshes after unsaved edits and model replacement, and clears invalid, dismissed and closed searches", () => {
  vi.useFakeTimers()
  const code = codeEditor()
  const subscription = registerEditorSearchHighlights(code.code, "/project/file.vue")
  subscriptions.push(subscription)
  setEditorSearchHighlights(owner, search)
  const calls = code.findMatches.mock.calls.length
  setEditorSearchHighlights(owner, { ...search, paths: new Set([...search.paths, "/project/other.vue"]) })
  expect(code.findMatches).toHaveBeenCalledTimes(calls)
  code.edit("\nneedle")
  vi.advanceTimersByTime(150)
  expect(code.decorations().map(item => item.range.startLineNumber)).toEqual([2])
  code.replace()
  expect(code.findMatches).toHaveBeenCalledTimes(calls + 2)
  setEditorSearchHighlights(owner, { ...search, regex: true, query: "[" })
  expect(code.decorations()).toHaveLength(0)
  setEditorSearchHighlights(owner, search)
  expect(code.decorations()).toHaveLength(1)
  setEditorSearchHighlights(owner, { ...search, paths: new Set() })
  expect(code.decorations()).toHaveLength(0)
  setEditorSearchHighlights(owner, { ...search, query: "" })
  expect(code.decorations()).toHaveLength(0)
  setEditorSearchHighlights(owner, search)
  clearEditorSearchHighlights(owner)
  expect(code.decorations()).toHaveLength(0)
  subscription.dispose()
  expect(code.disposeContent).toHaveBeenCalled()
  expect(code.disposeModel).toHaveBeenCalled()
})
