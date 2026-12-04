import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { formatCodeFile, formatVueFile } from "@main/files/vue-formatting"

const source = '<template><div><span>text</span></div></template>\n<script setup lang="ts">const value:string="hello";</script>'
const defaults = { tabSize: 8, insertSpaces: false }
it('applies project formatting rules to TypeScript and JSON and leaves unsupported files untouched', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vessel-code-save-format-'))
  try {
    await writeFile(join(root, '.prettierrc'), JSON.stringify({ semi: false, singleQuote: true, tabWidth: 4, useTabs: false }))
    expect(await formatCodeFile(join(root, 'a.ts'), 'const value:string="hello";', defaults)).toBe("const value: string = 'hello'\n")
    expect(await formatCodeFile(join(root, 'a.json'), '{"value":1}', defaults)).toBe('{ "value": 1 }\n')
    expect(await formatCodeFile(join(root, 'a.py'), 'print(1)', defaults)).toBeNull()
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("uses the nearest config and file overrides ahead of editor defaults, and rereads changed JSON config", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-prettier-config-"))
  try {
    const directory = join(root, "src", "nested")
    await mkdir(directory, { recursive: true })
    await writeFile(join(root, ".prettierrc"), JSON.stringify({ semi: false, singleQuote: true, useTabs: false, tabWidth: 2, overrides: [{ files: "*.vue", options: { tabWidth: 4 } }] }))
    const path = join(directory, "App.vue")
    const formatted = await formatVueFile(path, source, defaults)
    expect(formatted).toContain("const value: string = 'hello'\n")
    expect(formatted).toContain("\n    <div>")
    expect(formatted).not.toContain("\t")
    await writeFile(join(directory, ".prettierrc.json"), JSON.stringify({ semi: true, singleQuote: false, tabWidth: 3, useTabs: false }))
    expect(await formatVueFile(path, source, defaults)).toContain('const value: string = "hello";')
    expect(await formatVueFile(path, source, defaults)).toContain("\n   <div>")
    await writeFile(join(directory, ".prettierrc.json"), JSON.stringify({ semi: false, singleQuote: true, useTabs: false, tabWidth: 2 }))
    expect(await formatVueFile(path, source, defaults)).toContain("const value: string = 'hello'\n")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("supports package.json, YAML and JavaScript configs plus EditorConfig", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-prettier-formats-"))
  try {
    await writeFile(join(root, ".editorconfig"), "root = true\n[*]\nindent_style = space\nindent_size = 3\nend_of_line = lf\n")
    await writeFile(join(root, "package.json"), JSON.stringify({ prettier: { semi: false, singleQuote: true } }))
    const path = join(root, "App.vue")
    expect(await formatVueFile(path, source, defaults)).toContain("\n   <div>")
    expect(await formatVueFile(path, source, defaults)).toContain("const value: string = 'hello'\n")
    await rm(join(root, "package.json"))
    await writeFile(join(root, ".prettierrc.yml"), "semi: false\nsingleQuote: true\ntabWidth: 5\n")
    expect(await formatVueFile(path, source, defaults)).toContain("\n     <div>")
    await rm(join(root, ".prettierrc.yml"))
    await writeFile(join(root, "prettier.config.cjs"), "module.exports = { semi: false, singleQuote: true, tabWidth: 6 }")
    expect(await formatVueFile(path, source, defaults)).toContain("\n      <div>")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("reports broken configs and resolves configured plugins from the configuration directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-prettier-errors-"))
  try {
    const path = join(root, "App.vue")
    await writeFile(join(root, ".prettierrc"), '{"semi":')
    await expect(formatVueFile(path, source, defaults)).rejects.toThrow()
    await writeFile(join(root, "test-plugin.cjs"), "module.exports = { options: {} }")
    await writeFile(join(root, ".prettierrc"), JSON.stringify({ plugins: ["./test-plugin.cjs"], semi: false }))
    expect(await formatVueFile(path, source, defaults)).toContain('const value: string = "hello"\n')
    await expect(formatVueFile("relative.vue", source, defaults)).rejects.toThrow("参数无效")
  } finally { await rm(root, { recursive: true, force: true }) }
})
