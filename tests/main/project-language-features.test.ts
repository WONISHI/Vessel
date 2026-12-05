import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { expect, it, vi } from "vitest"
import { queryProjectLanguage } from "@main/diagnostics/project-language-features"
import { hashSource, writeProjectEdits } from "@main/files/project-text-edits"

const faults = vi.hoisted(() => ({ failCommit: false }))
vi.mock("node:fs/promises", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs/promises")>()
  return { ...fs, async rename(source: string, destination: string) {
    if (faults.failCommit && basename(source) === "replacement" && basename(destination) === "second.ts") throw new Error("simulated commit failure")
    return fs.rename(source, destination)
  } }
})

it("uses one project graph for Vue hover and signature, TSX references, rename, and a Vue quick fix", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-language-features-"))
  try {
    const math = join(root, "math.ts")
    const tsx = join(root, "Other.tsx")
    const vue = join(root, "App.vue")
    const definition = "export function scale(value: number, factor: number) { return value * factor }\n"
    const jsx = "import { scale } from './math'\nexport const product = scale(3, 4)\n"
    const sfc = "<script setup lang=\"ts\">\nimport { scale } from './math'\nimport Child from './Child.vue'\nconst result = scale(2, 5)\n</script>\n<template>{{ result }}</template>\n"
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, jsx: "preserve", module: "ESNext", moduleResolution: "Bundler" }, include: ["*.ts", "*.tsx", "*.vue"] }))
    await writeFile(join(root, "Child.vue"), "<template><div>Child</div></template>")
    await Promise.all([writeFile(math, definition), writeFile(tsx, jsx), writeFile(vue, sfc)])
    const common = { root, path: vue, documents: [] }
    const call = sfc.lastIndexOf("scale(")
    const hover = queryProjectLanguage({ ...common, kind: "hover", offset: call + 1 })
    expect(hover.hover?.text).toContain("scale(value: number, factor: number): number")
    expect(hover.hover?.span.start).toBe(call)
    const signature = queryProjectLanguage({ ...common, kind: "signature", offset: call + "scale(2, ".length })
    expect(signature.signature?.activeParameter).toBe(1)
    expect(signature.signature?.items[0].parameters.map(item => item.label)).toEqual(["value: number", "factor: number"])
    const hints = queryProjectLanguage({ ...common, kind: "inlayHints", start: 0, length: sfc.length }).inlayHints!
    expect(hints).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "parameter", text: "value:", position: sfc.indexOf("2, 5") }),
      expect.objectContaining({ kind: "parameter", text: "factor:", position: sfc.indexOf("5)") }),
      expect.objectContaining({ kind: "type", text: ": number", position: sfc.indexOf("result") + "result".length })
    ]))
    expect(queryProjectLanguage({ ...common, kind: "definition", offset: call + 1 }).locations).toEqual([expect.objectContaining({ path: math, lineNumber: 1 })])
    const moduleOffset = sfc.indexOf("./math")
    const moduleDefinition = queryProjectLanguage({ ...common, kind: "definition", offset: moduleOffset + 2 })
    expect(moduleDefinition.locations?.[0]).toMatchObject({ path: math, originSpan: { start: moduleOffset - 1, length: "'./math'".length } })
    const childOffset = sfc.indexOf("./Child.vue")
    expect(queryProjectLanguage({ ...common, kind: "definition", offset: childOffset + 3 }).locations?.[0]).toMatchObject({ path: join(root, "Child.vue"), originSpan: { start: childOffset - 1, length: "'./Child.vue'".length } })
    const references = queryProjectLanguage({ ...common, kind: "references", offset: call + 1, includeDeclaration: true })
    expect(references.locations?.map(item => item.path)).toEqual(expect.arrayContaining([math, tsx, vue]))

    const erroneous = sfc.replace("scale(2, 5)", "Math.MAX(2, 5)")
    const fixes = queryProjectLanguage({ ...common, documents: [{ path: vue, content: erroneous }], kind: "fixes", diagnostics: [{ code: 2551, start: erroneous.indexOf("MAX"), length: 3 }], tabSize: 2, insertSpaces: true })
    expect(fixes.fixes?.[0]?.edits).toEqual([expect.objectContaining({ path: vue, before: erroneous, changes: [expect.objectContaining({ text: "max", start: erroneous.indexOf("MAX") })] })])

    const declarationRequest = { ...common, path: math, offset: definition.indexOf("scale") + 1 }
    expect(queryProjectLanguage({ ...declarationRequest, kind: "prepareRename" }).rename?.name).toBe("scale")
    expect(queryProjectLanguage({ ...declarationRequest, kind: "rename", name: "return" }).reason).toContain("标识符")
    const rename = queryProjectLanguage({ ...declarationRequest, kind: "rename", name: "multiply" })
    expect(rename.edits?.map(edit => edit.path).sort()).toEqual([math, tsx, vue].sort())
    const entries = rename.edits!.map(edit => {
      const content = [...edit.changes].sort((a, b) => b.start - a.start).reduce((text, change) =>
        text.slice(0, change.start) + change.text + text.slice(change.start + change.length), edit.before)
      return { path: edit.path, content, beforeHash: edit.beforeHash, diskHash: edit.diskHash }
    })
    await writeProjectEdits(root, entries)
    for (const path of [math, tsx, vue]) {
      const updated = await readFile(path, "utf8")
      expect(updated).toContain("multiply")
      expect(updated).not.toContain("scale")
    }
  } finally { await rm(root, { recursive: true, force: true }) }
}, 20_000)

it("preflights all destinations and preserves files when a closed target has changed", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-language-write-"))
  try {
    const first = join(root, "first.ts")
    const second = join(root, "second.vue")
    await writeFile(first, "original first")
    await writeFile(second, "modified second")
    await expect(writeProjectEdits(root, [
      { path: first, content: "replacement", beforeHash: hashSource("original first"), diskHash: hashSource("original first") },
      { path: second, content: "replacement", beforeHash: hashSource("original second"), diskHash: hashSource("original second") }
    ])).rejects.toThrow("文件已变化")
    expect(await readFile(first, "utf8")).toBe("original first")
    expect(await readFile(second, "utf8")).toBe("modified second")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("rolls back a previous file when a later replacement fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-language-rollback-"))
  try {
    const first = join(root, "first.ts")
    const second = join(root, "second.ts")
    const original = "old value"
    await Promise.all([writeFile(first, original), writeFile(second, original)])
    faults.failCommit = true
    await expect(writeProjectEdits(root, [first, second].map(path => ({ path, content: "new value", beforeHash: hashSource(original), diskHash: hashSource(original) })))).rejects.toThrow("simulated commit failure")
    expect(await Promise.all([readFile(first, "utf8"), readFile(second, "utf8")])).toEqual([original, original])
    expect((await readdir(root)).sort()).toEqual(["first.ts", "second.ts"])
  } finally { faults.failCommit = false; await rm(root, { recursive: true, force: true }) }
})


it("classifies Vue script symbols in source coordinates, including an unsaved edit", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-semantic-"))
  try {
    const path = join(root, "App.vue")
    const script = `type FileItem = { id: string }
const materialRows: { attachments: FileItem[] }[] = []
/** @description 收集个人档案 @returns 附件 */
function getFormData() {
  const attachments: { ossId: string }[] = []
  for (const row of materialRows) {
    for (const file of row.attachments) attachments.push({ ossId: file.id })
  }
  return attachments
}
`
    const sfc = '<script setup lang="ts">\n' + script + '</script>\n<template>{{ getFormData() }}</template>'
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler" }, include: ["*.vue"] }))
    await writeFile(path, sfc)
    const common = { root, path, documents: [] }
    const tokens = queryProjectLanguage({ ...common, kind: "semanticTokens", start: 0, length: sfc.length }).semanticTokens!
    const at = (offset: number) => {
      const index = tokens.findIndex((start, index) => index % 3 === 0 && start === offset)
      return index < 0 ? undefined : { type: (tokens[index + 2] >> 8) - 1, readonly: Boolean(tokens[index + 2] & 8), text: sfc.slice(tokens[index], tokens[index] + tokens[index + 1]) }
    }
    expect(at(sfc.indexOf("getFormData"))).toMatchObject({ type: 10, text: "getFormData" })
    expect(at(sfc.indexOf("attachments:", sfc.indexOf("function")))).toMatchObject({ type: 7, readonly: true, text: "attachments" })
    expect(at(sfc.indexOf("row of"))).toMatchObject({ type: 7, readonly: true, text: "row" })
    expect(at(sfc.indexOf("file of"))).toMatchObject({ type: 7, readonly: true, text: "file" })
    expect(at(sfc.lastIndexOf("getFormData"))).toMatchObject({ type: 10, text: "getFormData" })
    for (let index = 0; index < tokens.length; index += 3) {
      expect(tokens[index]).toBeGreaterThanOrEqual(0)
      expect(tokens[index] + tokens[index + 1]).toBeLessThanOrEqual(sfc.length)
      expect(sfc.slice(tokens[index], tokens[index] + tokens[index + 1])).not.toContain("__VLS")
    }
    const draft = sfc.replace(/getFormData/g, "getDraftAttachments")
    const start = draft.indexOf("function")
    const edited = queryProjectLanguage({ ...common, documents: [{ path, content: draft }], kind: "semanticTokens", start, length: draft.indexOf("</script>") - start }).semanticTokens!
    expect(edited.some((offset, index) => index % 3 === 0 && offset === draft.indexOf("getDraftAttachments"))).toBe(true)
  } finally { await rm(root, { recursive: true, force: true }) }
}, 20_000)
