import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useLiveSearchResults } from "@/pages/search/use-live-search-results"
import { setSearchEditorModels } from "@/pages/search/editor-models"
import type { editor } from "monaco-editor"

const state = vi.hoisted(() => ({ models: [] as any[], created: undefined as ((model: any) => void) | undefined }))
const models = {
  getModels: () => state.models,
  onDidCreateModel: (listener: (model: any) => void) => { state.created = listener; return { dispose: vi.fn() } }
}
afterEach(() => { cleanup(); state.models = []; state.created = undefined; setSearchEditorModels(undefined) })

it("updates unsaved matches, counts and line numbers without rerunning disk search", async () => {
  let content = "needle"
  let changed: (() => void) | undefined
  const dispose = vi.fn()
  const model = {
    uri: { fsPath: "/project/file.ts" }, isDisposed: () => false,
    onWillDispose: () => ({ dispose: vi.fn() }),
    getFullModelRange: () => ({}), getLineContent: (line: number) => content.split("\n")[line - 1],
    findMatches: vi.fn(() => content.split("\n").flatMap((text, index) => text.includes("needle") ? [{ range: { startLineNumber: index + 1, startColumn: 1, endColumn: 7 } }] : [])),
    onDidChangeContent: (listener: () => void) => { changed = listener; return { dispose } }
  }
  state.models = [model]
  setSearchEditorModels(models as unknown as typeof editor)
  const base = { matches: [{ path: "/project/file.ts", relativePath: "file.ts", line: 1, column: 1, text: "needle", ranges: [{ start: 0, end: 6 }] }], truncated: false }
  const { result, unmount, rerender } = renderHook(({ base }) => useLiveSearchResults(base, "needle", false, false, false), { initialProps: { base } })
  await waitFor(() => expect(changed).toBeTruthy())
  const initialCalls = model.findMatches.mock.calls.length
  for (let batch = 0; batch < 10; batch++) rerender({ base: { ...base, matches: [...base.matches] } })
  expect(model.findMatches).toHaveBeenCalledTimes(initialCalls)
  act(() => { content = "other"; changed!() })
  await waitFor(() => expect(result.current.matches).toHaveLength(0))
  act(() => { content = "\nneedle\nneedle"; changed!() })
  await waitFor(() => expect(result.current.matches.map(match => match.line)).toEqual([2, 3]))
  expect(model.findMatches).toHaveBeenLastCalledWith("needle", {}, false, false, null, false, 20001)
  unmount()
  expect(dispose).toHaveBeenCalled()
})
