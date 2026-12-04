import { expect, it, vi } from "vitest"
import { linkedTagPairs, registerLinkedTagEditing } from "@/components/core/canvas/variants/code/linked-tag-editing"
vi.mock("@/components/core/canvas/variants/code/linked-tag-worker-client", async () => {
  const { linkedTagPairs } = await import("@/components/core/canvas/variants/code/linked-tag-parser")
  return { requestLinkedTags: (_owner: symbol, _model: number, source: string) => linkedTagPairs(source), releaseLinkedTags: vi.fn() }
})

it('pairs nested Vue components and HTML elements without matching attributes, interpolation strings, comments or script text', async () => {
  const source = `<template><My.Panel :title="'a > b'"><div>{{ '<fake></fake>' }}</div><!-- <ignored></ignored> --><input><el-button>Go</el-button></My.Panel></template>\n<script setup>const tag = '<pretend></pretend>'</script>`
  const pairs = await linkedTagPairs(source)
  expect(pairs.map(pair => pair.map(span => source.slice(span.start, span.start + span.length)))).toEqual(expect.arrayContaining([['template', 'template'], ['My.Panel', 'My.Panel'], ['div', 'div'], ['el-button', 'el-button'], ['script', 'script']]))
  expect(pairs).toHaveLength(5)
})
it('ignores self-closing, void and unmatched tags', async () => {
  const source = '<template><Child/><br><span>unclosed</template>'
  const pairs = await linkedTagPairs(source)
  expect(pairs.flat().some(span => ['Child', 'br', 'span'].includes(source.slice(span.start, span.start + span.length)))).toBe(false)
})
it('returns linked ranges only at tag names and discards results for changed models', async () => {
  let provider: any, version = 1
  registerLinkedTagEditing({ languages: { registerLinkedEditingRangeProvider: (_selector: unknown, value: unknown) => { provider = value; return { dispose: vi.fn() } } }, Range: { fromPositions: (start: unknown, end: unknown) => ({ start, end }) } } as any)
  const source = '<template><div title="value">text</div></template>'
  const model = { getVersionId: () => version, getValue: () => source, getOffsetAt: (position: { column: number }) => position.column - 1, getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }), isDisposed: () => false }
  const position = { lineNumber: 1, column: source.indexOf('div') + 2 }, token = { isCancellationRequested: false }
  expect((await provider.provideLinkedEditingRanges(model, position, token)).ranges).toHaveLength(2)
  expect(await provider.provideLinkedEditingRanges(model, { lineNumber: 1, column: source.indexOf('value') + 2 }, token)).toBeNull()
  const stale = provider.provideLinkedEditingRanges(model, position, token)
  version++
  expect(await stale).toBeNull()
})
