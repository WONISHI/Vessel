import { afterEach, expect, it, vi } from "vitest"
import type { Monaco } from "@monaco-editor/react"
import type { editor, languages } from "monaco-editor"
import { emmetCompletions } from "@/components/core/canvas/variants/code/emmet-completions"
import { registerEmmetCompletions } from "@/components/core/canvas/variants/code/emmet-provider"
import { requestEmmetCompletions, releaseLinkedTags } from "@/components/core/canvas/variants/code/linked-tag-worker-client"
import { codeEditorFeatures } from "@/components/core/canvas/variants/code/editor-features"

vi.mock("@/components/core/canvas/variants/code/linked-tag-worker-client", () => ({ requestEmmetCompletions: vi.fn(), releaseLinkedTags: vi.fn() }))
afterEach(() => vi.clearAllMocks())

const complete = (marked: string) => emmetCompletions(marked.replace("|", ""), marked.indexOf("|"), "  ", "\n")

it("offers the standard html, html:5 and html:xml snippets from the screenshot", async () => {
  const items = await complete("html|")
  expect(items.map(item => item.label)).toEqual(["html", "html:xml", "html:5"])
  const html5 = items.find(item => item.label === "html:5")!
  expect(html5.text).toContain("<!DOCTYPE html>")
  expect(html5.text).toContain("<head>")
  expect(html5.text).toContain("<body>")
  expect(html5.text).toMatch(/\$\{\d+:Document\}/)
  expect(html5).toMatchObject({ start: 0, end: 4 })
})

it("expands nested/repeated abbreviations and replaces the entire abbreviation including <", async () => {
  const items = await complete("<template>\n  ul>li.item$*3|\n</template>")
  expect(items[0].text).toContain('<li class="item1">')
  expect(items[0].text).toContain('<li class="item3">')
  expect(items[0].text).toContain("\n  <li")
  const source = "<template>\n  <div|\n</template>"
  const tags = await complete(source)
  expect(tags[0].text).toMatch(/^<div>/)
  expect(tags[0].start).toBe(source.indexOf("<div"))
  expect(tags[0].end).toBe(source.indexOf("|"))
  expect((await complete("!|"))[0].text).toContain("<!DOCTYPE html>")
})

it.each([
  '<div class="html|',
  '<div :title="a > html|',
  '<!-- html| -->',
  '<template>{{ html| }}</template>',
  '<template>{{ { nested: { name: "}}" } } + html| }}</template>',
  '<script setup>const html| = "value"</script>',
  '<SCRIPT>const text = "<div>"; html|</SCRIPT>',
  '<style scoped>.html| { color: red }</style>'
])("suppresses markup snippets outside template text: %s", async source => {
  expect(await complete(source)).toEqual([])
})

it("resumes after embedded code and comments and bounds expansion work", async () => {
  expect((await complete('<script>const text = "<div>"</script>\nhtml|')).map(item => item.label)).toContain("html:5")
  expect((await complete('<!-- ignored -->\nhtml|')).map(item => item.label)).toContain("html:xml")
  const items = await complete("ul>li*99999999|")
  expect(items[0].text.match(/<li>/g)!.length).toBeLessThanOrEqual(100)
  expect(await complete(`${" ".repeat(2100)}html|`)).toEqual([])
})

function setup() {
  let provider!: languages.CompletionItemProvider
  const dispose = vi.fn(), register = vi.fn((_selector: unknown, value: languages.CompletionItemProvider) => { provider = value; return { dispose } })
  const monaco = { languages: { registerCompletionItemProvider: register, CompletionItemKind: { Snippet: 27 }, CompletionItemInsertTextRule: { InsertAsSnippet: 4 } }, Range: { fromPositions: (start: unknown, end: unknown) => ({ start, end }) } }
  const subscription = registerEmmetCompletions(monaco as unknown as Monaco)
  let version = 1
  const model = { getValueLength: () => 4, getLineContent: () => "html", getValue: () => "html", getOffsetAt: () => 4, getVersionId: () => version,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }), getEOL: () => "\n", isDisposed: () => false,
    getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }) } as unknown as editor.ITextModel
  const token = { isCancellationRequested: false, onCancellationRequested: vi.fn() }
  const query = () => provider.provideCompletionItems(model, { lineNumber: 1, column: 5 }, { triggerKind: 0 }, token)
  return { register, subscription, dispose, query, token, edit: () => { version++ } }
}

it("registers live snippet suggestions for HTML and Vue with correct insertion ranges and placeholders", async () => {
  const instance = setup()
  vi.mocked(requestEmmetCompletions).mockResolvedValue(await complete("html|"))
  const result = await instance.query()
  expect(instance.register.mock.calls[0][0]).toEqual(["html", "vue"])
  expect(result?.incomplete).toBe(true)
  const item = result?.suggestions.find(item => item.label === "html:5")
  expect(item).toMatchObject({ kind: 27, insertTextRules: 4, detail: "Emmet 缩写", range: { start: { lineNumber: 1, column: 1 }, end: { lineNumber: 1, column: 5 } } })
  expect(requestEmmetCompletions).toHaveBeenCalledWith(expect.any(Symbol), 1, "html", 4, { indent: "  ", newline: "\n" })
  expect(codeEditorFeatures).toMatchObject({ snippetSuggestions: "top", suggestOnTriggerCharacters: true, quickSuggestions: { other: true } })
  instance.subscription.dispose()
  expect(instance.dispose).toHaveBeenCalledOnce()
  expect(releaseLinkedTags).toHaveBeenCalledOnce()
})

it.each(["edit", "cancel", "dispose"] as const)("discards pending Emmet results after %s", async action => {
  let done!: (items: Awaited<ReturnType<typeof emmetCompletions>>) => void
  vi.mocked(requestEmmetCompletions).mockImplementation(() => new Promise(resolve => { done = resolve }))
  const instance = setup()
  const pending = instance.query()
  if (action === "edit") instance.edit()
  else if (action === "cancel") instance.token.isCancellationRequested = true
  else instance.subscription.dispose()
  done(await complete("html|"))
  expect(await pending).toBeNull()
  if (action !== "dispose") instance.subscription.dispose()
})
