import { afterEach, expect, it, vi } from "vitest"
import { mockCalendarBrowser } from "./calendar-browser-mocks"
import { registerVueHighlighting } from "@/components/core/canvas/variants/code/vue-highlighting"
import { registerMonacoTheme } from "@/components/core/canvas/variants/code/theme"
import { encodeProjectSemanticTokens, projectSemanticLegend } from "@/components/core/canvas/variants/code/project-semantic-tokens"
import { githubMonacoTheme } from "@/features/editor-appearance/github-theme/monaco"

afterEach(() => vi.unstubAllGlobals())

it("uses the actual embedded script grammar for JSDoc tags, without coloring ordinary comments or strings as tags", async () => {
  mockCalendarBrowser()
  document.queryCommandSupported = vi.fn(() => false)
  const monaco = await import("monaco-editor")
  const { registerScriptHighlighting } = await import("@/components/core/canvas/variants/code/script-highlighting")
  const script = registerScriptHighlighting(monaco), vue = registerVueHighlighting(monaco)
  registerMonacoTheme(monaco)
  monaco.editor.setTheme("vessel-github-light")
  const source = '<script setup lang="ts">\n/**\n * @description 收集附件\n * @returns 附件\n */\n// @description 普通注释\nconst text: string = "@returns"\nfunction getFormData() { return [] }\n</script>'
  try {
    // colorize awaits embedded-language initialization; raw tokenization alone can
    // otherwise pass while a lazily loaded native grammar later replaces it.
    const html = await monaco.editor.colorize(source, "vue", {})
    const lines = monaco.editor.tokenize(source, "vue")
    expect(lines[2].map(token => token.type)).toContain("comment.doc.tag.ts")
    expect(lines[3].map(token => token.type)).toContain("comment.doc.tag.ts")
    expect(lines[5].map(token => token.type)).not.toContain("comment.doc.tag.ts")
    expect(lines[6].map(token => token.type)).not.toContain("comment.doc.tag.ts")
    expect(lines[6].map(token => token.type)).toContain("type.primitive.ts")
    expect(html).toContain("@description")
    await monaco.editor.colorize("/** @returns value */", "javascript", {})
    expect(monaco.editor.tokenize("/** @returns value */", "javascript")[0].map(token => token.type)).toContain("comment.doc.tag.js")
    const model = monaco.editor.createModel("const attachments = []\nfunction getFormData() {}", "typescript")
    try {
      const encoded = encodeProjectSemanticTokens(model, [32, 11, 11 << 8, 6, 11, (8 << 8) | 9, 6, 11, 8 << 8, -1, 2, 2048])
      expect([...encoded]).toEqual([0, 6, 11, 7, 1, 1, 9, 11, 10, 0])
      // Exercise Monaco's real semantic styling/model renderer, rather than only
      // checking that the configuration contains the expected palette strings.
      const { StandaloneServices } = await import("monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js")
      const { ISemanticTokensStylingService } = await import("monaco-editor/esm/vs/editor/common/services/semanticTokensStyling.js")
      const { IThemeService } = await import("monaco-editor/esm/vs/platform/theme/common/themeService.js")
      const { toMultilineTokens2 } = await import("monaco-editor/esm/vs/editor/common/services/semanticTokensProviderStyling.js")
      const styling = StandaloneServices.get(ISemanticTokensStylingService).getStyling({ getLegend: () => projectSemanticLegend })
      const native = model as any
      native.tokenization.forceTokenization(2)
      native.tokenization.setPartialSemanticTokens(model.getFullModelRange(), toMultilineTokens2({ data: encoded }, styling, "typescript"))
      const colorMap = StandaloneServices.get(IThemeService).getColorTheme().tokenTheme.getColorMap()
      const markup = document.createElement("div")
      markup.innerHTML = html
      const tag = [...markup.querySelectorAll("span")].find(node => node.textContent === "@description")!
      const tagColor = Number(tag.className.match(/mtk(\d+)/)![1])
      expect(colorMap[tagColor].toString()).toBe("#cf222e")
      const tokens = native.tokenization.getLineTokens(2)
      expect(colorMap[tokens.getForeground(tokens.findTokenIndexAtOffset(9))].toString()).toBe("#8250df")
      const firstLine = native.tokenization.getLineTokens(1)
      expect(colorMap[firstLine.getForeground(firstLine.findTokenIndexAtOffset(6))].toString()).toBe("#0550ae")
      expect(monaco.editor.colorizeModelLine(model, 2)).toContain("getFormData")
    } finally { model.dispose() }
  } finally { vue.dispose(); script.dispose() }
}, 15000)

it.each([false, true])("maps semantic identifiers and readonly modifiers to GitHub colors (dark=%s)", dark => {
  const rules = githubMonacoTheme(dark).rules
  const color = (token: string) => rules.filter(rule => rule.token === token).at(-1)?.foreground
  expect(color("function")).toBe(dark ? "d2a8ff" : "8250df")
  expect(color("method.defaultLibrary")).toBe(dark ? "d2a8ff" : "8250df")
  expect(color("variable.readonly")).toBe(dark ? "79c0ff" : "0550ae")
  expect(color("variable.readonly.defaultLibrary")).toBe(color("variable.readonly"))
  expect(color("parameter")).toBe(dark ? "ffa657" : "953800")
  expect(color("comment.doc.tag")).toBe(dark ? "ff7b72" : "cf222e")
})
