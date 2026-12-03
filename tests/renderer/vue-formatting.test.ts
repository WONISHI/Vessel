import { expect, it, vi } from "vitest"
import { formatVue, registerVueFormatting } from "@/components/core/canvas/variants/code/vue-formatting"

it("formats Vue templates, TypeScript setup scripts and scoped SCSS using Prettier", async () => {
  const input = '<template><div :class="{active:count>0}">{{ count }}</div></template>\n<script setup lang="ts">const count:number=1;const data={name:"test"}</script>\n<style scoped lang="scss">.box{color:red;&:hover{color:blue;}}</style>'
  const formatted = await formatVue(input, { tabSize: 2, insertSpaces: true })
  expect(formatted).toContain('  <div :class="{ active: count > 0 }">{{ count }}</div>')
  expect(formatted).toContain("const count: number = 1;")
  expect(formatted).toContain("  &:hover {")
  expect(await formatVue(formatted, { tabSize: 2, insertSpaces: true })).toBe(formatted)
})

it("registers the native Vue formatter and drops edits superseded by typing or cancellation", async () => {
  const register = vi.fn()
  registerVueFormatting({ languages: { registerDocumentFormattingEditProvider: register } } as any)
  expect(register.mock.calls[0][0]).toBe("vue")
  const provider = register.mock.calls[0][1]
  expect(provider.displayName).toBe("Prettier - Code formatter")
  let version = 1
  const range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 24 }
  const model = { getVersionId: () => version, getValue: () => "<template><div/></template>", getFullModelRange: () => range, isDisposed: () => false }
  const token = { isCancellationRequested: false }
  const options = { tabSize: 2, insertSpaces: true }
  expect(await provider.provideDocumentFormattingEdits(model, options, token)).toEqual([{ range, text: "<template><div /></template>\n" }])
  const stale = provider.provideDocumentFormattingEdits(model, options, token)
  version++
  expect(await stale).toEqual([])
  const cancelled = provider.provideDocumentFormattingEdits(model, options, token)
  token.isCancellationRequested = true
  expect(await cancelled).toEqual([])
})

it("passes the current file path and unsaved content to the project-aware formatter", async () => {
  const register = vi.fn()
  registerVueFormatting({ languages: { registerDocumentFormattingEditProvider: register } } as any)
  const format = vi.fn().mockResolvedValue('<template><div /></template>\n')
  vi.stubGlobal("electronAPI", { formatVueFile: format })
  try {
    const range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 24 }
    const model = { uri: { scheme: "file", fsPath: "/project/src/App.vue" }, getVersionId: () => 1, getValue: () => "<template><div/></template>", getFullModelRange: () => range, isDisposed: () => false }
    const options = { tabSize: 2, insertSpaces: true }
    expect(await register.mock.calls[0][1].provideDocumentFormattingEdits(model, options, { isCancellationRequested: false })).toEqual([{ range, text: '<template><div /></template>\n' }])
    expect(format).toHaveBeenCalledWith(model.uri.fsPath, model.getValue(), options)
  } finally { vi.unstubAllGlobals() }
})
