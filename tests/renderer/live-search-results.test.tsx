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
  const { result, unmount, rerender } = renderHook(({ base }) => useLiveSearchResults(base, { root: "/project", query: "needle" }), { initialProps: { base } })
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

function match(path: string) {
  return { path, relativePath: path.replace("/project/", ""), line: 1, column: 1, text: "a", ranges: [{ start: 0, end: 1 }] }
}
function buffer(path: string, count: number) {
  const changed = new Set<() => void>(), disposing = new Set<() => void>()
  let disposed = false
  const model = {
    uri: { fsPath: path, scheme: "file" }, isDisposed: () => disposed,
    getFullModelRange: () => ({}), getLineContent: () => "a",
    findMatches: vi.fn((...args: any[]) => Array.from({ length: Math.min(count, args[6]) }, (_, i) => ({ range: { startLineNumber: i + 1, startColumn: 1, endColumn: 2 } }))),
    onDidChangeContent: (listener: () => void) => { changed.add(listener); return { dispose: () => { changed.delete(listener) } } },
    onWillDispose: (listener: () => void) => { disposing.add(listener); return { dispose: () => { disposing.delete(listener) } } },
    edit: (next: number) => { count = next; changed.forEach(listener => listener()) },
    dispose: () => { disposed = true; disposing.forEach(listener => listener()) }
  }
  return model
}

it("merges independent disk and open-buffer budgets instead of capping the combined count", () => {
  state.models = [buffer("/project/open.ts", 20000), buffer("/project/unsaved.vue", 12930)]
  setSearchEditorModels(models as unknown as typeof editor)
  const base = { matches: Array.from({ length: 20000 }, () => match("/project/disk.ts")), truncated: true }
  const { result } = renderHook(() => useLiveSearchResults(base, { root: "/project", query: "a" }))
  expect(result.current.matches).toHaveLength(52930)
  expect(new Set(result.current.matches.map(hit => hit.path)).size).toBe(3)
  expect(result.current.truncated).toBe(true)
  expect(state.models.every(model => model.findMatches.mock.calls.length === 1)).toBe(true)
})

it("replaces disk hits, respects a per-model limit, and stops collecting subsequent models", () => {
  state.models = [buffer("/project/first.ts", 2), buffer("/project/overflow.ts", 4), buffer("/project/last.ts", 1)]
  setSearchEditorModels(models as unknown as typeof editor)
  const base = { matches: [match("/project/first.ts"), match("/project/overflow.ts"), match("/project/last.ts"), match("/project/disk.ts")], truncated: false }
  const { result } = renderHook(() => useLiveSearchResults(base, { root: "/project", query: "a", maxResults: 3 }))
  expect(result.current.matches.map(hit => hit.relativePath)).toEqual(["first.ts", "first.ts", "overflow.ts", "overflow.ts", "overflow.ts", "last.ts", "disk.ts"])
  expect(result.current.truncated).toBe(true)
})

it("finds newly matching buffers even without disk hits, filters projects/scopes/globs, and updates on tab changes", () => {
  state.models = [buffer("/project/src/one.ts", 1), buffer("/project/src/two.vue", 1), buffer("/project/src/no.md", 1), buffer("/project/src/excluded.ts", 1), buffer("/project/other/no.ts", 1), buffer("/project-neighbor/src/no.ts", 1)]
  setSearchEditorModels(models as unknown as typeof editor)
  const base = { matches: [], truncated: false }
  const options = { root: "/project", query: "a", paths: ["src"], include: "*.{ts,vue}", exclude: "excluded.ts" }
  const { result, rerender } = renderHook(({ options }) => useLiveSearchResults(base, options), { initialProps: { options } })
  expect(result.current.matches.map(hit => hit.relativePath)).toEqual(["src/one.ts", "src/two.vue"])
  const added = buffer("/project/src/added.vue", 1)
  act(() => { state.models.push(added); state.created?.(added) })
  expect(result.current.matches.map(hit => hit.relativePath)).toContain("src/added.vue")
  act(() => added.dispose())
  expect(result.current.matches.map(hit => hit.relativePath)).not.toContain("src/added.vue")
  rerender({ options: { ...options, root: "/project-neighbor" } })
  expect(result.current.matches.map(hit => hit.path)).toEqual(["/project-neighbor/src/no.ts"])
})

it("suppresses obsolete disk hits with empty unsaved contents and restores them after closing the tab", () => {
  const model = buffer("/project/file.ts", 0)
  state.models = [model]
  setSearchEditorModels(models as unknown as typeof editor)
  const base = { matches: [match("/project/file.ts")], truncated: false }
  const { result } = renderHook(() => useLiveSearchResults(base, { root: "/project", query: "a" }))
  expect(result.current.matches).toEqual([])
  act(() => { state.models = []; state.created?.(model) })
  expect(result.current.matches).toEqual(base.matches)
})

it("updates saved exclude settings without leaking old overlays and bypasses them only when requested", async () => {
  state.models = [buffer("/project/private/file.ts", 1), buffer("/project/public/file.ts", 1), buffer("/project/.git/config", 1)]
  setSearchEditorModels(models as unknown as typeof editor)
  const getSettings = vi.fn().mockResolvedValue({ ignoredFiles: "private" })
  vi.stubGlobal("electronAPI", { getSettings })
  try {
    const base = { matches: [], truncated: false }
    const { result, rerender } = renderHook(({ includeIgnored }) => useLiveSearchResults(base, { root: "/project", query: "a", includeIgnored }), { initialProps: { includeIgnored: false } })
    await waitFor(() => expect(result.current.matches.map(hit => hit.relativePath)).toEqual(["public/file.ts"]))
    getSettings.mockResolvedValue({ ignoredFiles: "private, public" })
    act(() => window.dispatchEvent(new Event("vessel:settings-saved")))
    await waitFor(() => expect(result.current.matches).toEqual([]))
    rerender({ includeIgnored: true })
    expect(result.current.matches).toHaveLength(3)
  } finally { vi.unstubAllGlobals() }
})

it("uses actual Monaco buffer contents and occurrence coordinates instead of saved disk rows", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  document.queryCommandSupported = vi.fn(() => false)
  const monaco = await import("monaco-editor")
  const model = monaco.editor.createModel("a a\r\n中文 A\r\n", "plaintext", monaco.Uri.file("/project/actual.txt"))
  state.models = [model]
  setSearchEditorModels(models as unknown as typeof editor)
  try {
    const { result, unmount } = renderHook(() => useLiveSearchResults({ matches: [], truncated: false }, { root: "/project", query: "a" }))
    expect(result.current.matches.map(hit => [hit.line, hit.column])).toEqual([[1, 1], [1, 3], [2, 4]])
    act(() => model.setValue("other"))
    await waitFor(() => expect(result.current.matches).toHaveLength(0))
    unmount()
  } finally { model.dispose(); vi.unstubAllGlobals() }
}, 15000)
