export type Span = { start: number; length: number }
type Node = { type: number; tag?: string; isSelfClosing?: boolean; loc?: { start: { offset: number }; end: { offset: number }; source: string }; children?: Node[]; branches?: Node[] }
let parser: Promise<typeof import("@vue/language-core/lib/template/compile")> | undefined

/**
 * Vue AST 正确跳过注释、插值字符串、script 文本和带引号属性，不能用简单标签正则替代全文解析。
 * 生产交互由 linked-tag.worker.ts 调用此函数；直接导出保留给解析测试，不应在光标事件中直接调用。
 * 2M 字符上限限制最坏解析成本；移动到 Worker 只消除界面阻塞，不代表解析本身没有 CPU 成本。
 */
export async function linkedTagPairs(source: string): Promise<Span[][]> {
  if (source.length > 2_000_000) return []
  parser ??= import("@vue/language-core/lib/template/compile")
  const { compileTemplate } = await parser
  const ast = compileTemplate(source, { parseMode: "html", onError: () => {} })
  const pending = [ast as unknown as Node], pairs: Span[][] = []
  while (pending.length) {
    const node = pending.pop()!
    if (node.children) pending.push(...node.children)
    if (node.branches) pending.push(...node.branches)
    if (node.type !== 1 || node.isSelfClosing || !node.tag || !node.loc) continue
    const closing = /<\/([\w.:-]+)\s*>$/.exec(node.loc.source)
    if (!closing || closing[1] !== node.tag || !node.loc.source.startsWith(`<${node.tag}`)) continue
    pairs.push([{ start: node.loc.start.offset + 1, length: node.tag.length }, { start: node.loc.end.offset - closing[0].length + 2, length: node.tag.length }])
  }
  return pairs
}

