import type { ContentMatch } from "@vessel/type"

// 增量分组与行缓存的协作边界见 docs/performance/编辑器与项目资源库优化上下文.md。
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

/** Default search order: files before subdirectories at each level, then natural filename order. */
function compareSearchPaths(first: string, second: string): number {
  const left = first.replace(/\\/g, "/").split("/")
  const right = second.replace(/\\/g, "/").split("/")
  const length = Math.min(left.length, right.length)
  for (let index = 0; index < length; index++) {
    const leftFile = index === left.length - 1
    const rightFile = index === right.length - 1
    if (leftFile !== rightFile) return leftFile ? -1 : 1
    const a = left[index], b = right[index]
    if (leftFile) return names.compare(a, b) || (a === b ? 0 : a < b ? -1 : 1)
    const lowerA = a.toLowerCase(), lowerB = b.toLowerCase()
    if (lowerA !== lowerB) return lowerA < lowerB ? -1 : 1
  }
  return 0
}

/** Stream arrival order must not determine where a file or occurrence appears. */
export function groupSearchResults(matches: ContentMatch[]): [string, ContentMatch[]][] {
  const groups = new Map<string, ContentMatch[]>()
  for (const match of matches) {
    const group = groups.get(match.path)
    if (group) group.push(match)
    else groups.set(match.path, [match])
  }
  const sorted = [...groups.entries()]
  sorted.sort((first, second) => compareSearchPaths(first[1][0].relativePath, second[1][0].relativePath))
  for (const [, occurrences] of sorted) occurrences.sort((first, second) => first.line - second.line || first.column - second.column)
  return sorted
}

/**
 * 流式结果到达时只复制、排序本批影响的文件组，未变化的文件数组保持引用，供行缓存复用。
 * 只有旧结果完整地按引用保留为前缀才算追加；改查询、移除结果或编辑器覆盖结果时必须重建。
 * 不可原地修改已发布的分组，否则旧 React 渲染会读到新结果；前缀校验/扁平输出仍有线性成本。
 */
export function createSearchResultGrouper() {
  let previous: ContentMatch[] = [], sorted: [string, ContentMatch[]][] = []
  let groups = new Map<string, ContentMatch[]>()
  return (matches: ContentMatch[]): [string, ContentMatch[]][] => {
    const append = previous.length <= matches.length && previous.every((match, index) => matches[index] === match)
    if (!append) { groups = new Map(); sorted = [] }
    const touched = new Map<string, ContentMatch[]>()
    for (let i = append ? previous.length : 0; i < matches.length; i++) {
      const match = matches[i]
      let group = touched.get(match.path)
      if (!group) { group = [...(groups.get(match.path) ?? [])]; touched.set(match.path, group) }
      group.push(match)
    }
    for (const [path, group] of touched) {
      group.sort((a, b) => a.line - b.line || a.column - b.column)
      groups.set(path, group)
    }
    if (touched.size) {
      const known = new Set(sorted.map(([path]) => path))
      sorted = sorted.map(([path, group]) => [path, touched.get(path) ?? group])
      for (const [path, group] of touched) {
        if (known.has(path)) continue
        let left = 0, right = sorted.length
        while (left < right) {
          const middle = (left + right) >>> 1
          if (compareSearchPaths(sorted[middle][1][0].relativePath, group[0].relativePath) < 0) left = middle + 1
          else right = middle
        }
        sorted.splice(left, 0, [path, group])
      }
    }
    previous = matches
    return sorted
  }
}
