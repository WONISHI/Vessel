import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ProjectFileEdit } from "@vessel/type"
import { afterEach, expect, it, vi } from "vitest"
import { useEffect, useState } from "react"
import { registerProjectLanguage, type RenameSymbol } from "@/components/core/canvas/variants/code/project-language-providers"
import { RenameSymbolDialog } from "@/components/core/canvas/variants/code/rename-symbol-dialog"

const mocks = vi.hoisted(() => ({
  providers: new Map<string, any>(), models: new Map<string, any>(), disposals: [] as ReturnType<typeof vi.fn>[], success: vi.fn()
}))
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: vi.fn(), info: vi.fn() } }))
vi.mock("@/components/core/canvas/variants/code/monaco", () => {
  const register = (name: string, provider: unknown) => {
    mocks.providers.set(name, provider)
    const dispose = vi.fn()
    mocks.disposals.push(dispose)
    return { dispose }
  }
  return { monaco: {
    KeyCode: { F2: 60 }, Uri: { file: (path: string) => ({ fsPath: path }) }, Range: { fromPositions: (start: unknown, end: unknown) => ({ start, end }) },
    editor: { EditorOption: { readOnly: 1 }, getModel: (uri: { fsPath: string }) => mocks.models.get(uri.fsPath), registerCommand: (_id: string, provider: unknown) => register("command", provider) },
    languages: {
      InlayHintKind: { Type: 1, Parameter: 2 },
      registerDocumentRangeSemanticTokensProvider: (_selector: unknown, provider: unknown) => register("semantic", provider),
      registerInlayHintsProvider: (_selector: unknown, provider: unknown) => register("inlayHints", provider),
      registerHoverProvider: (_selector: unknown, provider: unknown) => register("hover", provider),
      registerSignatureHelpProvider: (_selector: unknown, provider: unknown) => register("signature", provider),
      registerReferenceProvider: (_selector: unknown, provider: unknown) => register("references", provider),
      registerCodeActionProvider: (_selector: unknown, provider: unknown) => register("actions", provider)
    }
  } }
})

const root = "/project"
const path = `${root}/App.vue`
const closed = `${root}/math.ts`
const source = "const value = 1"
const edit = (path: string): ProjectFileEdit => ({ path, before: source, beforeHash: "before", diskHash: "disk", changes: [{ start: 6, length: 5, text: "amount" }] })
const token = { isCancellationRequested: false }
const position = { lineNumber: 1, column: 7 }

function makeEditor() {
  let version = 1
  const model = {
    uri: { fsPath: path, scheme: "file" }, getLanguageId: () => "vessel-vue", getValue: () => source, getValueLength: () => source.length, getVersionId: () => version,
    bump: () => { version++ }, isDisposed: () => false, getOffsetAt: ({ column }: { column: number }) => column - 1,
    getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }), getEOL: () => "\n", getOptions: () => ({ tabSize: 2, insertSpaces: true }),
    pushStackElement: vi.fn(), pushEditOperations: vi.fn(), getFullModelRange: vi.fn()
  }
  mocks.models.set(path, model)
  const editor = { getModel: () => model, getPosition: () => position, addAction: (action: unknown) => { mocks.providers.set("rename", action); return { dispose: vi.fn() } } }
  return { model, editor }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); mocks.models.clear(); mocks.providers.clear(); mocks.disposals.length = 0; vi.clearAllMocks() })

it("routes F2 through the rename dialog and commits open and closed files in one batch", async () => {
  const getProjectLanguage = vi.fn().mockResolvedValueOnce({ rename: { name: "value", span: { start: 6, length: 5 } } }).mockResolvedValueOnce({ edits: [edit(path), edit(closed)] })
  const applyProjectEdits = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("electronAPI", { getProjectLanguage, applyProjectEdits })
  const { editor, model } = makeEditor()
  function Harness() {
    const [rename, setRename] = useState<RenameSymbol>()
    useEffect(() => registerProjectLanguage(editor as any, model as any, root, async () => [], setRename).dispose, [])
    return rename && <RenameSymbolDialog symbol={rename} onClose={() => setRename(undefined)} />
  }
  const view = render(<Harness />)
  await act(async () => mocks.providers.get("rename").run(editor))
  fireEvent.change(screen.getByRole("textbox", { name: "新符号名" }), { target: { value: "amount" } })
  fireEvent.click(screen.getByRole("button", { name: "重命名" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(getProjectLanguage).toHaveBeenLastCalledWith({ root, path, kind: "rename", name: "amount", offset: 6, documents: [{ path, content: source }] })
  expect(applyProjectEdits).toHaveBeenCalledExactlyOnceWith(root, [path, closed].map(path => ({ path, content: "const amount = 1", beforeHash: "before", diskHash: "disk" })))
  expect(model.pushEditOperations).toHaveBeenCalledOnce()
  view.unmount()
  expect(mocks.disposals.every(dispose => dispose.mock.calls.length === 1)).toBe(true)
})

it("discards hover results for an older model version and runs quick fixes only when selected", async () => {
  let finish!: (result: unknown) => void
  const getProjectLanguage = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve })).mockResolvedValueOnce({ fixes: [{ title: "Change spelling", edits: [edit(path)] }] })
  const applyProjectEdits = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("electronAPI", { getProjectLanguage, applyProjectEdits })
  const { editor, model } = makeEditor()
  const registered = registerProjectLanguage(editor as any, model as any, root, async () => [], vi.fn())
  const hover = mocks.providers.get("hover").provideHover(model, position, token)
  model.bump()
  finish({ hover: { span: { start: 6, length: 5 }, text: "const value: 1", documentation: "" } })
  await expect(hover).resolves.toBeNull()
  const actions = await mocks.providers.get("actions").provideCodeActions(model, undefined, { markers: [{ source: "TypeScript", code: "2551", startLineNumber: 1, startColumn: 7, endLineNumber: 1, endColumn: 12 }] }, token)
  expect(getProjectLanguage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "fixes", diagnostics: [{ code: 2551, start: 6, length: 5 }] }))
  expect(applyProjectEdits).not.toHaveBeenCalled()
  mocks.providers.get("command")(undefined, ...actions.actions[0].command.arguments)
  await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("已应用快速修复"))
  expect(applyProjectEdits).toHaveBeenCalledOnce()
  registered.dispose()
})

it('maps viewport inlay hints to Monaco positions and ignores cancelled or stale results', async () => {
  const getProjectLanguage = vi.fn().mockResolvedValue({ inlayHints: [{ position: 6, text: ': number', kind: 'type' }] })
  vi.stubGlobal('electronAPI', { getProjectLanguage })
  const { editor, model } = makeEditor()
  const registered = registerProjectLanguage(editor as any, model as any, root, async () => [], vi.fn())
  const range = { getStartPosition: () => ({ lineNumber: 1, column: 1 }), getEndPosition: () => ({ lineNumber: 1, column: source.length + 1 }) }
  const hints = await mocks.providers.get('inlayHints').provideInlayHints(model, range, token)
  expect(hints.hints[0]).toMatchObject({ label: ': number', kind: 1, position: { lineNumber: 1, column: 7 } })
  expect(getProjectLanguage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'inlayHints', start: 0, length: source.length }))
  let finish!: (result: unknown) => void
  getProjectLanguage.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = mocks.providers.get('inlayHints').provideInlayHints(model, range, token)
  model.bump(); finish({ inlayHints: [] })
  expect(await pending).toBeNull()
  registered.dispose()
})


it("encodes viewport semantics and rejects cancelled, stale and disposed responses", async () => {
  const getProjectLanguage = vi.fn().mockResolvedValue({ semanticTokens: [6, 5, (8 << 8) | 9] })
  vi.stubGlobal("electronAPI", { getProjectLanguage })
  const { editor, model } = makeEditor()
  const registered = registerProjectLanguage(editor as any, model as any, root, async () => [], vi.fn())
  const provider = mocks.providers.get("semantic")
  const range = { getStartPosition: () => ({ lineNumber: 1, column: 1 }), getEndPosition: () => ({ lineNumber: 1, column: source.length + 1 }) }
  expect(provider.getLegend().tokenTypes[7]).toBe("variable")
  const result = await provider.provideDocumentRangeSemanticTokens(model, range, token)
  expect([...result.data]).toEqual([0, 6, 5, 7, 1])
  expect(getProjectLanguage).toHaveBeenCalledWith(expect.objectContaining({ kind: "semanticTokens", start: 0, length: source.length }))
  let finish!: (result: unknown) => void
  getProjectLanguage.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = provider.provideDocumentRangeSemanticTokens(model, range, token)
  model.bump(); finish({ semanticTokens: [6, 5, 2048] })
  expect(await pending).toBeNull()
  expect(await provider.provideDocumentRangeSemanticTokens(model, range, { isCancellationRequested: true })).toBeNull()
  registered.dispose()
  expect(await provider.provideDocumentRangeSemanticTokens(model, range, token)).toBeNull()
})
