import type { ContentMatch } from "@vessel/type"

type FileRow = { kind: "file"; key: string; path: string; matches: ContentMatch[] }
type MatchRow = { kind: "match"; key: string; match: ContentMatch }
export type SearchResultRow = FileRow | MatchRow

/**
 * 虚拟列表只减少 DOM 数量；此缓存进一步避免每批结果重新创建所有行对象。
 * occurrence 用对象身份分配稳定 key，不能用数组下标：后来插入更靠前的匹配会改变下标。
 * WeakMap 随被替换的匹配释放；分组数组变化时新建文件行，保证数量和折叠信息及时更新。
 */
export function createSearchRows() {
  const files = new WeakMap<ContentMatch[], FileRow>(), occurrences = new WeakMap<ContentMatch, MatchRow>()
  let sequence = 0
  return (groups: [string, ContentMatch[]][], collapsed: ReadonlySet<string>): SearchResultRow[] => {
    const rows: SearchResultRow[] = []
    for (const [path, matches] of groups) {
      let file = files.get(matches)
      if (!file) { file = { kind: "file", key: path, path, matches }; files.set(matches, file) }
      rows.push(file)
      if (collapsed.has(path)) continue
      for (const match of matches) {
        let row = occurrences.get(match)
        if (!row) { row = { kind: "match", key: `${path}:${++sequence}`, match }; occurrences.set(match, row) }
        rows.push(row)
      }
    }
    return rows
  }
}
