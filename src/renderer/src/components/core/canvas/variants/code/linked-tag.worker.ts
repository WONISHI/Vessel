import { linkedTagPairs } from "./linked-tag-parser"

// 解析结果只返回偏移量；Monaco model/Range 留在主线程，避免跨线程传递编辑器实例。
self.onmessage = async ({ data }: MessageEvent<{ id: number; source: string }>) => {
  let pairs: Awaited<ReturnType<typeof linkedTagPairs>> = []
  try { pairs = await linkedTagPairs(data.source) } catch { /* Incomplete input has no linked ranges. */ }
  self.postMessage({ id: data.id, pairs })
}
