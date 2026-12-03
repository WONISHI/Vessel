import type { ContentMatch } from "@vessel/type"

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
