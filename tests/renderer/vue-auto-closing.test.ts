import { afterEach, expect, it, vi } from "vitest"
import type { Monaco } from "@monaco-editor/react"
import type { editor } from "monaco-editor"
import { autoClosingTag } from "@/components/core/canvas/variants/code/linked-tag-parser"
import { registerVueAutoClosingTags } from "@/components/core/canvas/variants/code/vue-auto-closing"
import { releaseLinkedTags, requestAutoClosingTag } from "@/components/core/canvas/variants/code/linked-tag-worker-client"

vi.mock("@/components/core/canvas/variants/code/linked-tag-worker-client", () => ({ requestAutoClosingTag: vi.fn(), releaseLinkedTags: vi.fn() }))
afterEach(() => vi.clearAllMocks())

it.each([
  ["<div>|", "</div>"],
  ["<template>\n  <div>|\n</template>", "</div>"],
  ["<template><ElForm.Item>|</template>", "</ElForm.Item>"],
  ["<template><my-panel\n :title=\"a > b\"\n>|</template>", "</my-panel>"],
  ["<template><div :title=\"'>'|\"", undefined],
  ["<template><div>|</div></template>", undefined],
  ["<template><img>|</template>", undefined],
  ["<template><input>|</template>", undefined],
  ["<template><Child />|</template>", undefined],
  ["<template><div></div>|</template>", undefined],
  ["<template><!-- <div>| --></template>", undefined],
  ["<template>{{ '<div>|' }}</template>", undefined],
  ["<script setup>const markup = '<div>|'</script>", undefined],
  ["<style>.item::after { content: '<div>|'; }</style>", undefined],
  ["<script setup lang=\"ts\">|", "</script>"],
  ["<style scoped>|", "</style>"]
])("closes only an unpaired opening tag at the typing position: %s", async (marked, expected) => {
  const offset = marked.indexOf("|")
  expect(await autoClosingTag(marked.replace("|", ""), offset)).toBe(expected)
})

function setup() {
  let type!: (text: string) => void
  let version = 1, language = "vue"
  let position = { lineNumber: 1, column: 6, equals: (other: { lineNumber: number; column: number }) => other.lineNumber === position.lineNumber && other.column === position.column }
  const selection = { isEmpty: () => true, getPosition: () => position }
  const model = { getLanguageId: () => language, getVersionId: () => version, getValue: () => "<div>", getOffsetAt: () => 5, isDisposed: () => false }
  const executeEdits = vi.fn(), pushUndoStop = vi.fn(), dispose = vi.fn()
  const instance = { getModel: () => model, getSelections: () => [selection], executeEdits, pushUndoStop, onDidType: (callback: typeof type) => { type = callback; return { dispose } } }
  const monaco = { Range: { fromPositions: (start: typeof position) => ({ start, end: start }) } }
  const subscription = registerVueAutoClosingTags(instance as unknown as editor.IStandaloneCodeEditor, monaco as unknown as Monaco)
  return { type: (text: string) => type(text), executeEdits, pushUndoStop, selection, dispose, subscription,
    edit: () => { version++ }, move: () => { position = { ...position, column: 7 } }, switchLanguage: () => { language = "typescript" } }
}

it("inserts the ending tag on > and keeps the caret between the tags", async () => {
  const instance = setup()
  vi.mocked(requestAutoClosingTag).mockResolvedValue("</div>")
  instance.type(">")
  await Promise.resolve()
  expect(requestAutoClosingTag).toHaveBeenCalledWith(expect.any(Symbol), 0, "<div>", 5)
  expect(instance.executeEdits).toHaveBeenCalledWith("vessel.vue-auto-close", [{ range: expect.any(Object), text: "</div>" }], [instance.selection])
  expect(instance.pushUndoStop).toHaveBeenCalledOnce()
  instance.subscription.dispose()
  expect(instance.dispose).toHaveBeenCalledOnce()
  expect(releaseLinkedTags).toHaveBeenCalledOnce()
})

it.each(["edit", "move", "dispose"] as const)("discards worker replies after %s", async action => {
  let resolve!: (value: string | undefined) => void
  vi.mocked(requestAutoClosingTag).mockImplementation(() => new Promise(done => { resolve = done }))
  const instance = setup()
  instance.type(">")
  if (action === "dispose") instance.subscription.dispose()
  else instance[action]()
  resolve("</div>")
  await Promise.resolve()
  expect(instance.executeEdits).not.toHaveBeenCalled()
  if (action !== "dispose") instance.subscription.dispose()
})

it("does not query the worker for other typing or script-language models", () => {
  const instance = setup()
  instance.type("x")
  instance.type("<div>")
  instance.switchLanguage()
  instance.type(">")
  expect(requestAutoClosingTag).not.toHaveBeenCalled()
  instance.subscription.dispose()
})
