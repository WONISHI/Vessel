import type { Monaco } from "@monaco-editor/react"
import type { editor } from "monaco-editor"

import { requestLinkedTags, releaseLinkedTags } from "./linked-tag-worker-client"
import type { Span } from "./linked-tag-parser"
export { linkedTagPairs } from "./linked-tag-parser"

export function registerLinkedTagEditing(monaco: Monaco) {
  // 同一模型版本只解析一次；查询不同光标位置仅查已解析的标签对，不能退回界面线程解析全文。
  // WeakMap 不额外延长 Monaco model 生命周期；owner 用于 provider 销毁时释放它的 Worker 任务。
  const cache = new WeakMap<editor.ITextModel, { version: number; pairs: Promise<Span[][]> }>()
  const owner = Symbol("linked-tags")
  const models = new WeakMap<editor.ITextModel, number>()
  let nextModel = 0
  const provider = monaco.languages.registerLinkedEditingRangeProvider(["vue", "html"], {
    async provideLinkedEditingRanges(model, position, token) {
      if (token.isCancellationRequested) return null
      const version = model.getVersionId(), offset = model.getOffsetAt(position)
      let entry = cache.get(model)
      if (!entry || entry.version !== version) {
        let id = models.get(model)
        if (id === undefined) { id = ++nextModel; models.set(model, id) }
        entry = { version, pairs: requestLinkedTags(owner, id, model.getValue()) }
        cache.set(model, entry)
      }
      const pairs = await entry.pairs
      // 取消通知无法打断 Worker 中已执行的同步解析，因此回来后仍须核对取消状态和模型版本。
      if (token.isCancellationRequested || model.isDisposed() || model.getVersionId() !== version) return null
      const pair = pairs.find(spans => spans.some(span => offset >= span.start && offset <= span.start + span.length))
      return pair ? { ranges: pair.map(span => monaco.Range.fromPositions(model.getPositionAt(span.start), model.getPositionAt(span.start + span.length))), wordPattern: /[\w.:-]+/ } : null
    }
  })
  return { dispose() { provider.dispose(); releaseLinkedTags(owner) } }
}
