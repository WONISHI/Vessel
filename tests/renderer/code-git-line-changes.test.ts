import { afterEach, expect, it, vi } from "vitest"
import { registerGitLineChanges } from "@/components/core/canvas/variants/code/git-line-changes"
import type { GitDiffResponse } from "@/components/core/canvas/variants/code/git-line-diff"
const state = vi.hoisted(() => ({ receive: undefined as ((result: GitDiffResponse) => void) | undefined, post: vi.fn(), dispose: vi.fn(), peek: vi.fn(() => ({ dispose: vi.fn() })) }))
vi.mock("@/components/core/canvas/variants/code/git-diff-worker-client", () => ({ acquireGitDiffWorker: (receive: typeof state.receive) => { state.receive = receive; return { post: state.post, dispose: state.dispose } } }))
vi.mock("@/components/core/canvas/variants/code/git-change-peek", () => ({ openGitChangePeek: state.peek }))
vi.mock("@/components/core/canvas/variants/code/monaco", () => ({ monaco: {
  Range: class { constructor(public startLineNumber: number, public startColumn: number, public endLineNumber: number, public endColumn: number) {} },
  editor: { TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 }, MinimapPosition: { Gutter: 1 }, OverviewRulerLane: { Left: 1 }, MouseTargetType: { GUTTER_LINE_DECORATIONS: 4 } }
} }))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })
function fixture() {
  vi.useFakeTimers()
  let content = "a\nchanged\nc", changed = () => {}, focused = () => {}, switched = () => {}, mouse = (_event: any) => {}
  const getFileBaseline = vi.fn(async () => "a\nb\nc")
  vi.stubGlobal("electronAPI", { git: { getFileBaseline } })
  const model = { uri: { fsPath: "/repo/file.ts" }, isDisposed: () => false, getValue: () => content, getLineCount: () => content.split("\n").length, getLineMaxColumn: () => 10 }
  let current: typeof model | null = model
  const decorations = { set: vi.fn(), clear: vi.fn() }, disposed = vi.fn()
  const subscription = { dispose: disposed }
  const editor = { getModel: () => current, hasTextFocus: () => true, createDecorationsCollection: () => decorations,
    onDidChangeModelContent: (callback: () => void) => { changed = callback; return subscription },
    onDidFocusEditorText: (callback: () => void) => { focused = callback; return subscription },
    onDidChangeModel: (callback: () => void) => { switched = callback; return subscription },
    onMouseDown: (callback: typeof mouse) => { mouse = callback; return subscription } }
  const binding = registerGitLineChanges(editor as any, "/repo")
  const finish = () => state.receive!({ id: 1, version: state.post.mock.calls.at(-1)![0].version, changes: [{ kind: "modified", originalStart: 2, originalEnd: 3, modifiedStart: 2, modifiedEnd: 3 }] })
  return { binding, getFileBaseline, decorations, disposed, finish, focused: () => focused(), edit: (value: string) => { content = value; changed() }, switchAway: () => { current = null; switched() }, click: () => mouse({ event: { leftButton: true, preventDefault: vi.fn() }, target: { type: 4, position: { lineNumber: 2 } } }) }
}

it("debounces edits without Git IO, drops superseded worker replies and opens the correct hunk", async () => {
  const f = fixture()
  try {
    await vi.advanceTimersByTimeAsync(250)
    expect(f.getFileBaseline).toHaveBeenCalledOnce()
    const stale = state.post.mock.calls[0][0].version
    f.edit("a\nlatest\nc"); f.edit("a\nnewest\nc")
    await vi.advanceTimersByTimeAsync(250)
    expect(state.post).toHaveBeenCalledTimes(1)
    state.receive!({ id: 1, version: stale, changes: [] })
    expect(f.decorations.set).not.toHaveBeenCalled()
    expect(state.post).toHaveBeenCalledTimes(2)
    f.finish()
    expect(f.decorations.set.mock.calls[0][0][0].options.linesDecorationsClassName).toBe("vessel-git-modified")
    expect(f.getFileBaseline).toHaveBeenCalledOnce()
    f.click()
    expect(state.peek).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: "modified" }), "a\nb\nc", "a\nnewest\nc")
    const peek = state.peek.mock.results[0].value
    f.focused(); await vi.advanceTimersByTimeAsync(250)
    expect(peek.dispose).not.toHaveBeenCalled()
    f.edit("different")
    expect(peek.dispose).toHaveBeenCalledOnce()
  } finally { f.binding.dispose() }
  expect(f.disposed).toHaveBeenCalledTimes(4)
  expect(state.dispose).toHaveBeenCalledOnce()
})

it("refreshes after a commit and clears changes when HEAD matches, ignoring late work after model changes", async () => {
  const f = fixture()
  try {
    await vi.advanceTimersByTimeAsync(250); f.finish()
    f.getFileBaseline.mockResolvedValue("a\nchanged\nc")
    window.dispatchEvent(new Event("vessel:git-changed"))
    await vi.advanceTimersByTimeAsync(250)
    expect(state.post.mock.calls.at(-1)![0].original).toBe("a\nchanged\nc")
    state.receive!({ id: 1, version: state.post.mock.calls.at(-1)![0].version, changes: [] })
    expect(f.decorations.set).toHaveBeenLastCalledWith([])
    f.edit("a\nnew\nc"); await vi.advanceTimersByTimeAsync(250)
    const pending = state.post.mock.calls.at(-1)![0].version
    f.switchAway()
    state.receive!({ id: 1, version: pending, changes: [{ kind: "added", originalStart: 1, originalEnd: 1, modifiedStart: 1, modifiedEnd: 2 }] })
    expect(f.decorations.set).toHaveBeenLastCalledWith([])
  } finally { f.binding.dispose() }
})
