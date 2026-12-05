import { act, fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createRef } from "react"
import { FileSearch } from "@/components/workspace/components/layout-main/file-search"
import { TooltipProvider } from "@/components/ui/tooltip"
const editorMount = vi.hoisted(() => ({ callback: undefined as undefined | ((editor: any) => void), options: undefined as undefined | { automaticLayout?: boolean } }))
vi.mock("@/components/core/canvas/variants/code/monaco", () => ({ monaco: { Uri: { file: (path: string) => ({ toString: () => path }) }, KeyMod: { CtrlCmd: 1 }, KeyCode: { KeyS: 1 } } }))
vi.mock("@monaco-editor/react", () => ({
  default: ({ value, onChange, options, theme, onMount }: { value: string; onChange: (value: string) => void; theme: string; onMount: (editor: any) => void; options: { fontSize: number; fontFamily: string; theme?: string; automaticLayout?: boolean } }) => {
    editorMount.callback = onMount
    editorMount.options = options
    return (
    <textarea
      aria-label="code"
      data-editor-theme={theme}
      data-options-theme={options.theme}
      style={{ fontSize: options.fontSize, fontFamily: options.fontFamily }}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
    )
  }
}))
import { setEditorAppearance } from "@/features/editor-appearance/state"
import CodeCanvas from "@/components/core/canvas/variants/code/index"
import { codeLanguage } from "@/components/core/canvas/variants/code/language"
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = vi.fn() }) })
afterEach(() => { cleanup(); setEditorAppearance({}); document.documentElement.classList.remove("dark"); vi.unstubAllGlobals() })
it("opens Monaco's default find action from the file toolbar and Command-F", async () => {
  window.electronAPI = { readContent: vi.fn().mockResolvedValue("<template />") } as any
  const contentHost = createRef<HTMLDivElement>()
  render(<TooltipProvider>
    <FileSearch path="/native-find.vue" contentHost={contentHost} />
    <div ref={contentHost}><CodeCanvas activeFilePath="/native-find.vue" /></div>
  </TooltipProvider>)
  await screen.findByRole("textbox", { name: "code" })
  const find = vi.fn(), focus = vi.fn()
  const editor = {
    getModel: () => null,
    getAction: vi.fn(() => ({ run: find })), focus,
    restoreViewState: vi.fn(), saveViewState: () => null,
    createDecorationsCollection: () => ({ clear: vi.fn(), set: vi.fn() }),
    onDidChangeModelContent: () => ({ dispose: vi.fn() }),
    onDidChangeModel: () => ({ dispose: vi.fn() }),
    onDidFocusEditorText: () => ({ dispose: vi.fn() }),
    onDidType: () => ({ dispose: vi.fn() }),
    addCommand: vi.fn(),
  }
  act(() => editorMount.callback!(editor))
  const bounds = vi.spyOn(contentHost.current!, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList)
  try {
    fireEvent.click(screen.getByRole("button", { name: "搜索当前文件" }))
    expect(editor.getAction).toHaveBeenLastCalledWith("actions.find")
    expect(find).toHaveBeenCalledOnce()
    expect(focus).toHaveBeenCalledOnce()
    fireEvent.keyDown(window, { key: "f", metaKey: true })
    expect(find).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("textbox", { name: "文件内容关键词" })).toBeNull()
  } finally { bounds.mockRestore() }
})
it("keeps the resolved GitHub theme when opening another project or updating a retained editor", async () => {
  document.documentElement.classList.add("dark")
  setEditorAppearance({ editorTheme: "vessel-github" })
  window.electronAPI = { readContent: vi.fn().mockResolvedValue("const theme = true\n"), saveContent: vi.fn().mockResolvedValue(undefined) } as any
  const projects = (second: boolean) => <>
    <div hidden={second}><CodeCanvas activeFilePath="/theme-first/index.ts" workspacePath="/theme-first" /></div>
    {second && <CodeCanvas activeFilePath="/theme-second/index.ts" workspacePath="/theme-second" />}
  </>
  const view = render(projects(false))
  await screen.findByRole("textbox", { name: "code" })
  view.rerender(projects(true))
  const editor = await screen.findByRole("textbox", { name: "code" })
  expect(editor.getAttribute("data-editor-theme")).toBe("vessel-github-dimmed")
  expect(editor.hasAttribute("data-options-theme")).toBe(false)
  fireEvent.change(editor, { target: { value: "const theme = false\n" } })
  expect(editor.hasAttribute("data-options-theme")).toBe(false)
  view.rerender(projects(false))
  const retained = await screen.findByRole("textbox", { name: "code" })
  expect(retained.getAttribute("data-editor-theme")).toBe("vessel-github-dimmed")
  expect(retained.hasAttribute("data-options-theme")).toBe(false)
})
it("loads exact source and saves edits to the selected file", async () => {
  const save = vi.fn().mockResolvedValue(undefined)
  window.electronAPI = { readContent: vi.fn().mockResolvedValue("const x = 1\n"), saveContent: save } as unknown as Window["electronAPI"]
  render(<CodeCanvas activeFilePath="/repo/a.ts" />)
  const input = await screen.findByRole("textbox")
  const options = editorMount.options
  expect(options?.automaticLayout).toBe(false)
  expect(input.style.fontSize).toBe("12px")
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: "const x = 2\n" } })
  await waitFor(() => expect(save).toHaveBeenCalledWith("/repo/a.ts", "const x = 2\n"))
  expect(await screen.findByText("已保存")).toBeTruthy()
  expect(editorMount.options).toBe(options)
})
it("detects code types without routing binaries into the editor", () => {
  expect(codeLanguage("C:\\repo\\app.TSX")).toBe("typescript")
  expect(codeLanguage("/repo/.env.local")).toBe("plaintext")
  expect(codeLanguage("/repo/Dockerfile")).toBe("dockerfile")
  expect(codeLanguage("/repo/image.png")).toBeUndefined()
})

it("updates mounted code typography without reloading or saving the document", async () => {
  const read = vi.fn().mockResolvedValue("const typography = true\n")
  const save = vi.fn().mockResolvedValue(undefined)
  window.electronAPI = { readContent: read, saveContent: save } as any
  render(<CodeCanvas activeFilePath="/repo/editor-font-test.ts" />)
  const editor = await screen.findByRole("textbox", { name: "code" }) as HTMLTextAreaElement
  await waitFor(() => expect(editor.value).toContain("const typography"))
  act(() => setEditorAppearance({ editorFont: "Fira Code", editorFontSize: 21 }))
  expect(editor.style.fontSize).toBe("21px")
  expect(editor.style.fontFamily).toContain("Fira Code")
  expect(editor.value).toBe("const typography = true\n")
  expect(read).toHaveBeenCalledTimes(1)
  expect(save).not.toHaveBeenCalled()
})
