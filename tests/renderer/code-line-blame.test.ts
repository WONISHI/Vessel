import { afterEach, expect, it, vi } from "vitest"
import { blamePresentation, registerLineBlame } from "@/components/core/canvas/variants/code/line-blame"
vi.mock("@/components/core/canvas/variants/code/monaco", () => ({ monaco: {
  Range: class { constructor(public startLineNumber: number, public startColumn: number, public endLineNumber: number, public endColumn: number) {} },
  editor: { InjectedTextCursorStops: { None: 3 } }
} }))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it("queries uncached lines immediately, ignores stale responses and attaches safe hover information", async () => {
  vi.useFakeTimers()
  const requests: ((value: any) => void)[] = []
  const getLineBlame = vi.fn(() => new Promise(resolve => requests.push(resolve)))
  vi.stubGlobal("electronAPI", { git: { getLineBlame } })
  let line = 1
  let changed = () => undefined
  const model = { uri: { fsPath: "/repo/file.ts", toString: () => "file:///repo/file.ts" }, getVersionId: () => 1, getLineCount: () => 2, getLineContent: () => "code", getLineMaxColumn: () => 5, getValue: () => "code\ncode", isDisposed: () => false }
  const decorations = { clear: vi.fn(), set: vi.fn() }
  const subscribe = () => ({ dispose: vi.fn() })
  const editor = { getModel: () => model, getPosition: () => ({ lineNumber: line, column: 1 }), hasTextFocus: () => true, createDecorationsCollection: () => decorations,
    onDidChangeCursorPosition: (callback: () => void) => { changed = callback; return subscribe() }, onDidChangeModelContent: subscribe, onDidChangeModel: subscribe, onDidFocusEditorText: subscribe, onDidBlurEditorText: subscribe }
  const binding = registerLineBlame(editor as any, "/repo")
  expect(getLineBlame).toHaveBeenCalledTimes(1)
  changed() // Moving horizontally on the same line does not re-query Git.
  await vi.advanceTimersByTimeAsync(300)
  expect(getLineBlame).toHaveBeenCalledTimes(1)
  line = 2
  changed()
  expect(getLineBlame).toHaveBeenCalledTimes(2)
  const blame = { author: "Author", email: "author@example.com", timestamp: Date.now(), hash: "a".repeat(40), message: "Summary\n\nFull body", uncommitted: false }
  requests[0](blame)
  await Promise.resolve()
  expect(decorations.set).not.toHaveBeenCalled()
  requests[1](blame)
  await Promise.resolve()
  const decoration = decorations.set.mock.calls[0][0][0]
  expect(decoration.range.startLineNumber).toBe(2)
  expect(decoration.options.after.content).toContain("Summary")
  expect(decoration.options.hoverMessage.value).toContain("Full body")
  expect(decoration.options.hoverMessage.isTrusted).toBe(false)
  binding.dispose()
  expect(decorations.clear).toHaveBeenCalled()
})

it("marks uncommitted lines explicitly", () => {
  expect(blamePresentation({ author: "", email: "", timestamp: 0, hash: "0".repeat(40), message: "", uncommitted: true }).label).toBe("尚未提交的修改")
})

function snapshotFixture(focusedInitially = true) {
  vi.useFakeTimers()
  const replies: ((value: any) => void)[] = []
  const getFileBlame = vi.fn(() => new Promise(resolve => replies.push(resolve))), getLineBlame = vi.fn()
  vi.stubGlobal("electronAPI", { git: { getFileBlame, getLineBlame } })
  let line = 1, version = 1, focused = focusedInitially, text = "first\nsecond\nthird"
  const callbacks: Record<string, (...args: any[]) => void> = {}
  const model = { uri: { fsPath: "/repo/file.ts", toString: () => "file:///repo/file.ts" }, getVersionId: () => version, getLineContent: (line: number) => text.split("\n")[line - 1], getLineMaxColumn: (line: number) => text.split("\n")[line - 1].length + 1, getValue: () => text, getValueLength: () => text.length, getLineCount: () => text.split("\n").length, isDisposed: () => false }
  const decorations = { clear: vi.fn(), set: vi.fn() }
  const on = (key: string) => (callback: (...args: any[]) => void) => { callbacks[key] = callback; return { dispose: vi.fn() } }
  const binding = registerLineBlame({ getModel: () => model, getPosition: () => ({ lineNumber: line, column: 1 }), hasTextFocus: () => focused, createDecorationsCollection: () => decorations,
    onDidChangeCursorPosition: on("cursor"), onDidChangeModelContent: on("edit"), onDidChangeModel: on("model"), onDidFocusEditorText: on("focus"), onDidBlurEditorText: on("blur") } as any, "/repo")
  const commit = (message: string) => ({ author: "Author", email: "author@test", timestamp: Date.now(), hash: message.repeat(40).slice(0, 40), message, uncommitted: false })
  const result = { commits: [commit("one"), commit("two")], ranges: [{ start: 1, count: 1, commit: 0 }, { start: 2, count: 2, commit: 1 }] }
  return { binding, replies, result, getFileBlame, getLineBlame, decorations,
    move(value: number) { line = value; callbacks.cursor() },
    focus(value: boolean) { focused = value; callbacks[value ? "focus" : "blur"]() },
    insert() { text = "first\nnew\nsecond\nthird"; version++; callbacks.edit({ changes: [{ rangeOffset: 6, range: { startLineNumber: 2, endLineNumber: 2 }, text: "new\n" }] }) }
  }
}

it("preloads every line before focus and replaces cached annotations synchronously without clearing", async () => {
  const f = snapshotFixture(false)
  expect(f.getFileBlame).toHaveBeenCalledOnce()
  f.replies[0](f.result)
  await Promise.resolve()
  expect(f.decorations.set).not.toHaveBeenCalled()
  f.focus(true)
  expect(f.decorations.set.mock.lastCall![0][0].options.after.content).toContain("one")
  f.move(2)
  expect(f.decorations.set.mock.lastCall![0][0].range.startLineNumber).toBe(2)
  expect(f.decorations.set.mock.lastCall![0][0].options.after.content).toContain("two")
  expect(f.decorations.clear).not.toHaveBeenCalled()
  f.focus(false)
  f.decorations.set.mockClear()
  f.focus(true)
  expect(f.decorations.set).toHaveBeenCalledOnce()
  expect(f.getFileBlame).toHaveBeenCalledOnce()
  expect(f.getLineBlame).not.toHaveBeenCalled()
  f.binding.dispose()
})

it("maps unaffected cached lines through edits, marks touched lines immediately and rejects outdated snapshots", async () => {
  const f = snapshotFixture()
  f.replies[0](f.result)
  await Promise.resolve()
  f.insert()
  f.move(4)
  expect(f.decorations.set.mock.lastCall![0][0].options.after.content).toContain("two")
  f.move(2)
  expect(f.decorations.set.mock.lastCall![0][0].options.after.content).toContain("尚未提交的修改")
  expect(f.getFileBlame).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(400)
  expect(f.getFileBlame).toHaveBeenCalledTimes(2)
  window.dispatchEvent(new CustomEvent("vessel:git-repository-updated", { detail: "/repo" }))
  expect(f.getFileBlame).toHaveBeenCalledTimes(3)
  f.decorations.set.mockClear()
  f.replies[1](f.result)
  await Promise.resolve()
  expect(f.decorations.set).not.toHaveBeenCalled()
  f.binding.dispose()
  f.replies[2](f.result)
  await Promise.resolve()
  expect(f.decorations.set).not.toHaveBeenCalled()
})
