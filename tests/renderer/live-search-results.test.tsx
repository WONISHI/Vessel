import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useLiveSearchResults } from "@/pages/search/use-live-search-results"

const state = vi.hoisted(() => ({ models: [] as any[], created: undefined as ((model: any) => void) | undefined }))
vi.mock("@/components/core/canvas/variants/code/monaco", () => ({ monaco: { editor: {
  getModels: () => state.models,
  onDidCreateModel: (listener: (model: any) => void) => { state.created = listener; return { dispose: vi.fn() } }
} } }))
afterEach(() => { cleanup(); state.models = []; state.created = undefined })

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
  const base = { matches: [{ path: "/project/file.ts", relativePath: "file.ts", line: 1, column: 1, text: "needle", ranges: [{ start: 0, end: 6 }] }], truncated: false }
  const { result, unmount } = renderHook(() => useLiveSearchResults(base, "needle", false, false, false))
  await waitFor(() => expect(changed).toBeTruthy())
  act(() => { content = "other"; changed!() })
  await waitFor(() => expect(result.current.matches).toHaveLength(0))
  act(() => { content = "\nneedle\nneedle"; changed!() })
  await waitFor(() => expect(result.current.matches.map(match => match.line)).toEqual([2, 3]))
  expect(model.findMatches).toHaveBeenLastCalledWith("needle", {}, false, false, null, false, Number.MAX_SAFE_INTEGER)
  unmount()
  expect(dispose).toHaveBeenCalled()
})
