import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FilePreview } from "@/components/transit/file-preview/components/file-preview"
import { TransitTextPreview } from "@/components/transit/text-preview"
import { addTransit, deleteTransit, selectTransit, useTransit } from "@/components/transit/state"
import { documentSession } from "@/components/core/canvas/session/document-session"
import { NativeFileMenu } from "@/components/native-file-menu"
import { useStandaloneTransitSave } from "@/components/transit/save-command"
import type { NativeMenuAPI } from "@vessel/type"

vi.mock("@vessel/react-router", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/components/core/canvas/variants/code/monaco", () => ({}))
vi.mock("@/components/core/canvas/variants/code/theme", () => ({ registerMonacoTheme: vi.fn() }))
vi.mock("@/features/editor-appearance/use-monaco-theme", () => ({ useMonacoTheme: () => "light" }))
vi.mock("@/components/core/canvas/variants/markdown", () => ({ default: () => null }))
vi.mock("@/components/core/canvas/variants/pdf", () => ({ PdfDocument: () => null }))
vi.mock("@/components/transit/file-preview/components/office-preview", () => ({ OfficePreview: () => null }))
vi.mock("@monaco-editor/react", () => ({ default: ({ value, onChange, options, wrapperProps }: any) => <section {...wrapperProps}><textarea aria-label={options.ariaLabel} readOnly={options.readOnly || options.domReadOnly} value={value} onChange={event => onChange(event.target.value)} /></section> }))

let command: Parameters<NativeMenuAPI["onFileMenuCommand"]>[0]
const saveContent = vi.fn<(path: string, content: string) => Promise<void>>()
const readTransitFile = vi.fn()
const ids: string[] = []
const file = () => { const path = `/project/${crypto.randomUUID()}.vue`; return { id: path, kind: "file" as const, root: "/project", content: path, title: "index.vue" } }
beforeEach(() => {
  saveContent.mockReset().mockResolvedValue(undefined)
  readTransitFile.mockReset().mockResolvedValue({ kind: "text", content: "<template>old</template>" })
  vi.stubGlobal("electronAPI", { readTransitFile, saveContent, readContent: vi.fn(async () => "disk text"), onFileMenuCommand: (callback: typeof command) => { command = callback; return vi.fn() }, updateFileMenu: vi.fn(), getAppState: vi.fn(async () => []), getRecentWorkspaces: vi.fn(async () => []), setAppState: vi.fn(async () => {}) })
})
afterEach(() => { cleanup(); ids.splice(0).forEach(deleteTransit); selectTransit(null); vi.unstubAllGlobals() })

it("edits code files, automatically saves to the original path and updates preview metadata", async () => {
  const item = file(), loaded = vi.fn()
  render(<FilePreview item={item} onLoaded={loaded} />)
  const editor = await screen.findByRole("textbox", { name: "中转站文件编辑器" }) as HTMLTextAreaElement
  expect(editor.readOnly).toBe(false)
  fireEvent.change(editor, { target: { value: "<template>edited</template>" } })
  await waitFor(() => expect(saveContent).toHaveBeenCalledWith(item.content, "<template>edited</template>"))
  expect(loaded).toHaveBeenLastCalledWith({ kind: "text", content: "<template>edited</template>" })
  await screen.findByText("已保存到原文件")
  fireEvent.keyDown(editor, { key: "s", metaKey: true })
  expect(saveContent).toHaveBeenCalledTimes(2)
})

it("retains a failed file draft through switching away and allows retrying it after reopening", async () => {
  const item = file()
  saveContent.mockRejectedValueOnce(new Error("disk full"))
  const first = render(<FilePreview item={item} />)
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "unsaved draft" } })
  await screen.findByRole("alert")
  expect(documentSession(item.content).draft).toBe("unsaved draft")
  first.unmount()
  render(<FilePreview item={item} />)
  expect((await screen.findByRole("textbox") as HTMLTextAreaElement).value).toBe("unsaved draft")
  fireEvent.click(screen.getByRole("button", { name: "保存中转内容" }))
  await screen.findByText("已保存到原文件")
  expect(saveContent).toHaveBeenLastCalledWith(item.content, "unsaved draft")
  expect(documentSession(item.content).draft).toBeUndefined()
})

it("lets an accepted save finish after closing and waits for it before reopening", async () => {
  const item = file()
  let finish!: () => void
  saveContent.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  const first = render(<FilePreview item={item} />)
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "latest" } })
  first.unmount()
  readTransitFile.mockResolvedValue({ kind: "text", content: "latest" })
  render(<FilePreview item={item} />)
  expect(screen.queryByRole("textbox")).toBeNull()
  expect(readTransitFile).toHaveBeenCalledTimes(1)
  await act(async () => finish())
  expect((await screen.findByRole("textbox") as HTMLTextAreaElement).value).toBe("latest")
  expect(documentSession(item.content).pending).toBeUndefined()
})

it("persists edited clipboard text verbatim, including whitespace and empty content", () => {
  const store = renderHook(useTransit)
  act(() => addTransit(`fragment ${crypto.randomUUID()}`, "片段标题"))
  const id = store.result.current.selected!
  ids.push(id)
  const initial = store.result.current.items.find(item => item.id === id)!
  const first = render(<TransitTextPreview itemId={id} content={initial.content} />)
  const editor = screen.getByRole("textbox")
  fireEvent.change(editor, { target: { value: "  edited\n\n" } })
  expect(store.result.current.items.find(item => item.id === id)).toMatchObject({ title: "片段标题", kind: "text", content: "  edited\n\n" })
  expect(store.result.current.selected).toBe(id)
  first.unmount()
  render(<TransitTextPreview itemId={id} content={store.result.current.items.find(item => item.id === id)!.content} />)
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("  edited\n\n")
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } })
  const saved = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).find(value => value?.includes(id))!
  expect(JSON.parse(saved).find((item: { id: string }) => item.id === id).content).toBe("")
  expect(saveContent).not.toHaveBeenCalled()
})

it("keeps a clipboard draft when storage is full and retries it after switching back", () => {
  const store = renderHook(useTransit)
  act(() => addTransit(`quota ${crypto.randomUUID()}`))
  const id = store.result.current.selected!
  ids.push(id)
  const content = store.result.current.items.find(item => item.id === id)!.content
  const first = render(<TransitTextPreview itemId={id} content={content} />)
  const failure = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new DOMException("storage full", "QuotaExceededError") })
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "retained clipboard draft" } })
  expect(screen.getByRole("alert").textContent).toContain("草稿已保留")
  expect(store.result.current.items.find(item => item.id === id)!.content).toBe("retained clipboard draft")
  first.unmount()
  failure.mockRestore()
  render(<TransitTextPreview itemId={id} content={content} />)
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("retained clipboard draft")
  fireEvent.click(screen.getByRole("button", { name: "保存中转内容" }))
  expect(screen.queryByRole("alert")).toBeNull()
  expect(screen.getByText("已保存到中转站")).toBeTruthy()
})

it("routes the native save command to the focused transit editor instead of a workspace file", async () => {
  const item = file()
  saveContent.mockRejectedValueOnce(new Error("temporary failure"))
  render(<MemoryRouter><NativeFileMenu /><FilePreview item={item} /></MemoryRouter>)
  const editor = await screen.findByRole("textbox")
  fireEvent.change(editor, { target: { value: "retry from native menu" } })
  await screen.findByRole("alert")
  act(() => editor.focus())
  await act(async () => command("save"))
  await screen.findByText("已保存到原文件")
  expect(saveContent).toHaveBeenLastCalledWith(item.content, "retry from native menu")
})

it("handles native save in an independent preview window too", async () => {
  function Standalone() { useStandaloneTransitSave(true); return <FilePreview item={item} /> }
  const item = file()
  render(<Standalone />)
  const editor = await screen.findByRole("textbox")
  act(() => editor.focus())
  await act(async () => command("save"))
  await screen.findByText("已保存到原文件")
  expect(saveContent).toHaveBeenCalledWith(item.content, "<template>old</template>")
})
