import { afterEach, expect, it, vi } from "vitest"
import { blamePresentation, registerLineBlame } from "@/components/core/canvas/variants/code/line-blame"
vi.mock("@/components/core/canvas/variants/code/monaco", () => ({ monaco: {
  Range: class { constructor(public startLineNumber: number, public startColumn: number, public endLineNumber: number, public endColumn: number) {} },
  editor: { InjectedTextCursorStops: { None: 3 } }
} }))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it("debounces line changes, ignores stale responses and attaches safe hover information", async () => {
  vi.useFakeTimers()
  const requests: ((value: any) => void)[] = []
  const getLineBlame = vi.fn(() => new Promise(resolve => requests.push(resolve)))
  vi.stubGlobal("electronAPI", { git: { getLineBlame } })
  let line = 1
  let changed = () => undefined
  const model = { uri: { fsPath: "/repo/file.ts", toString: () => "file:///repo/file.ts" }, getVersionId: () => 1, getLineContent: () => "code", getLineMaxColumn: () => 5, getValue: () => "code\ncode", isDisposed: () => false }
  const decorations = { clear: vi.fn(), set: vi.fn() }
  const subscribe = () => ({ dispose: vi.fn() })
  const editor = { getModel: () => model, getPosition: () => ({ lineNumber: line, column: 1 }), hasTextFocus: () => true, createDecorationsCollection: () => decorations,
    onDidChangeCursorPosition: (callback: () => void) => { changed = callback; return subscribe() }, onDidChangeModelContent: subscribe, onDidFocusEditorText: subscribe, onDidBlurEditorText: subscribe }
  const binding = registerLineBlame(editor as any, "/repo")
  await vi.advanceTimersByTimeAsync(300)
  expect(getLineBlame).toHaveBeenCalledTimes(1)
  changed() // Moving horizontally on the same line does not re-query Git.
  await vi.advanceTimersByTimeAsync(300)
  expect(getLineBlame).toHaveBeenCalledTimes(1)
  line = 2
  changed()
  await vi.advanceTimersByTimeAsync(300)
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
