import { autoClosingTag, linkedTagPairs } from "./linked-tag-parser"
import type { EmmetCompletion } from "./emmet-completions"

// 解析结果只返回偏移量；Monaco model/Range 留在主线程，避免跨线程传递编辑器实例。
self.onmessage = async ({ data }: MessageEvent<{ id: number; source: string; offset?: number; emmet?: { indent: string; newline: string } }>) => {
  let pairs: Awaited<ReturnType<typeof linkedTagPairs>> = []
  let closingTag: string | undefined
  let completions: EmmetCompletion[] | undefined
  try {
    if (data.emmet && data.offset !== undefined) {
      const { emmetCompletions } = await import("./emmet-completions")
      completions = await emmetCompletions(data.source, data.offset, data.emmet.indent, data.emmet.newline)
    } else if (data.offset === undefined) pairs = await linkedTagPairs(data.source)
    else closingTag = await autoClosingTag(data.source, data.offset)
  } catch { /* Incomplete input has no linked ranges or closing tag. */ }
  self.postMessage({ id: data.id, pairs, closingTag, completions })
}
