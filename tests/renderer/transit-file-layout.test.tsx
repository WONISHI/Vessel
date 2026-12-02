import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { FilePreview } from "@/components/transit/file-preview/components/file-preview"

vi.mock("@/components/core/canvas/variants/code/monaco", () => ({}))
vi.mock("@/components/core/canvas/variants/code/theme", () => ({ registerMonacoTheme: vi.fn() }))
vi.mock("@/features/editor-appearance/use-monaco-theme", () => ({ useMonacoTheme: () => "vessel-github-light" }))
vi.mock("@/components/core/canvas/variants/markdown", () => ({ default: () => null }))
vi.mock("@/components/core/canvas/variants/pdf", () => ({ PdfDocument: () => null }))
vi.mock("@/components/transit/file-preview/components/office-preview", () => ({ OfficePreview: () => null }))
vi.mock("@monaco-editor/react", () => ({ default: ({ value, wrapperProps }: any) => <section data-testid="file-editor" {...wrapperProps}><div style={{ width: "100%", flex: 1 }}>{value}</div></section> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("gives Vue file previews a flex container that fills the available transit area", async () => {
  vi.stubGlobal("electronAPI", { readTransitFile: vi.fn(async () => ({ kind: "text", name: "index.vue", content: "<template>\n  <div>Hello</div>\n</template>" })) })
  render(<FilePreview item={{ id: "vue-preview", kind: "file", root: "/project", content: "/project/index.vue", title: "index.vue" } as any} />)
  const editor = await screen.findByTestId("file-editor")
  expect(editor.textContent).toContain("<div>Hello</div>")
  // Monaco's inner host has flex: 1 and relies on this wrapper being a flex box.
  expect(editor.style.display).toBe("flex")
  expect(editor.style.position).toBe("absolute")
  expect(editor.style.inset).toBe("0px")
  expect(editor.style.height).toBe("100%")
  expect(editor.parentElement?.classList.contains("relative")).toBe(true)
  expect(editor.parentElement?.style.flexBasis).toBe("0px")
})
