export type Span = { start: number; length: number }
type Node = { type: number; tag?: string; isSelfClosing?: boolean; loc?: { start: { offset: number }; end: { offset: number }; source: string }; children?: Node[]; branches?: Node[] }
let parser: Promise<typeof import("@vue/language-core/lib/template/compile")> | undefined

async function parse(source: string) {
  parser ??= import("@vue/language-core/lib/template/compile")
  const { compileTemplate } = await parser
  return compileTemplate(source, { parseMode: "html", onError: () => {} }) as unknown as Node
}

/**
 * Vue AST 正确跳过注释、插值字符串、script 文本和带引号属性，不能用简单标签正则替代全文解析。
 * 生产交互由 linked-tag.worker.ts 调用此函数；直接导出保留给解析测试，不应在光标事件中直接调用。
 * 2M 字符上限限制最坏解析成本；移动到 Worker 只消除界面阻塞，不代表解析本身没有 CPU 成本。
 */
export async function linkedTagPairs(source: string): Promise<Span[][]> {
  if (source.length > 2_000_000) return []
  const pending = [await parse(source)], pairs: Span[][] = []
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

const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

/** Called in the tag worker after typing >, never while moving the cursor. */
export async function autoClosingTag(source: string, offset: number): Promise<string | undefined> {
  if (source.length > 2_000_000 || source[offset - 1] !== ">") return
  const pending = [await parse(source)]
  while (pending.length) {
    const node = pending.pop()!
    if (node.children) pending.push(...node.children)
    if (node.branches) pending.push(...node.branches)
    if (node.type !== 1 || node.isSelfClosing || !node.tag || !node.loc || voidTags.has(node.tag)) continue
    const start = node.loc.start.offset
    if (start >= offset || !source.startsWith(`<${node.tag}`, start)) continue
    // Only the opening tag's final > qualifies, not one inside a quoted attribute.
    let quote = "", end = start + node.tag.length + 1
    for (; end < offset; end++) {
      const char = source[end]
      if (quote) { if (char === quote) quote = "" }
      else if (char === '"' || char === "'") quote = char
      else if (char === ">") break
    }
    if (end !== offset - 1 || quote) continue
    const closing = /<\/([\w.:-]+)\s*>$/.exec(node.loc.source)
    if (closing?.[1] === node.tag) return
    return `</${node.tag}>`
  }
  return undefined
}

