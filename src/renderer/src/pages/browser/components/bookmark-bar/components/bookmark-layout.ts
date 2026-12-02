export type BookmarkGroup = { id: string; name: string; urls: string[]; parentId?: string; domain?: string }
/** `bar` holds `b:<url>` and `g:<groupId>` tokens in display order; bookmarks missing from it follow in saved order. */
export type BookmarkLayout = { groups: BookmarkGroup[]; bar: string[]; autoGroupExcluded?: string[] }
export type GroupEntry<T> = { kind: "group"; token: string; group: BookmarkGroup; members: T[]; children: GroupEntry<T>[]; count: number }
export type BarEntry<T extends { url: string }> = { kind: "bookmark"; token: string; item: T } | GroupEntry<T>

export const EMPTY_LAYOUT: BookmarkLayout = { groups: [], bar: [] }
export const bookmarkToken = (url: string) => `b:${url}`
export const groupToken = (id: string) => `g:${id}`
export const MAX_GROUP_NAME = 24

/** Drops anything that no longer exists, guarantees a bookmark lives in at most one place and lists every bookmark in `bar`. */
export function normalizeLayout(value: unknown, urls: string[]): BookmarkLayout {
  const known = new Set(urls)
  const input = (value && typeof value === "object" ? value : {}) as Partial<BookmarkLayout>
  const used = new Set<string>()
  const groups: BookmarkGroup[] = []
  for (const group of Array.isArray(input.groups) ? input.groups : []) {
    if (!group || typeof group.id !== "string" || typeof group.name !== "string" || groups.some((item) => item.id === group.id)) continue
    const members = (Array.isArray(group.urls) ? group.urls : []).filter((url) => typeof url === "string" && known.has(url) && !used.has(url) && used.add(url))
    const parentId = typeof group.parentId === "string" && group.parentId ? group.parentId : undefined
    const domain = typeof group.domain === "string" && group.domain ? group.domain : undefined
    const trimmed = group.name.trim()
    const name = trimmed === domain ? trimmed : trimmed.slice(0, MAX_GROUP_NAME) || "未命名分组"
    groups.push({ id: group.id, name, urls: members, ...(parentId ? { parentId } : {}), ...(domain ? { domain } : {}) })
  }
  const byId = new Map(groups.map((group) => [group.id, group]))
  const invalidParents = groups.filter((group) => group.parentId && (!byId.has(group.parentId) || hasAncestorCycle(byId, group.id, group.parentId)))
  for (const group of invalidParents) delete group.parentId
  const bar: string[] = []
  const placed = new Set<string>()
  for (const token of Array.isArray(input.bar) ? input.bar : []) {
    if (typeof token !== "string" || placed.has(token)) continue
    const group = token.startsWith("g:") ? byId.get(token.slice(2)) : undefined
    if (group ? !group.parentId : token.startsWith("b:") && known.has(token.slice(2)) && !used.has(token.slice(2))) { bar.push(token); placed.add(token) }
  }
  // Make the order explicit: ungrouped bookmarks the layout has not seen yet (new or imported) come next, then any unplaced group.
  for (const url of urls) if (!used.has(url) && !placed.has(bookmarkToken(url))) { bar.push(bookmarkToken(url)); placed.add(bookmarkToken(url)) }
  for (const group of groups) if (!group.parentId && !placed.has(groupToken(group.id))) bar.push(groupToken(group.id))
  const excluded = [...new Set(Array.isArray(input.autoGroupExcluded) ? input.autoGroupExcluded : [])].filter((url) => known.has(url) && !used.has(url))
  return { groups, bar, ...(excluded.length ? { autoGroupExcluded: excluded } : {}) }
}

function hasAncestorCycle(groups: Map<string, BookmarkGroup>, id: string, parentId: string) {
  const seen = new Set([id])
  for (let ancestor: string | undefined = parentId; ancestor; ancestor = groups.get(ancestor)?.parentId) {
    if (seen.has(ancestor)) return true
    seen.add(ancestor)
  }
  return false
}

/** Build the folder tree once so both bookmark views include descendant counts. */
export function resolveGroups<T extends { url: string }>(items: T[], layout: BookmarkLayout): GroupEntry<T>[] {
  const byUrl = new Map(items.map((item) => [item.url, item]))
  const groups = new Map(layout.groups.map((group): [string, GroupEntry<T>] => [group.id, {
    kind: "group", token: groupToken(group.id), group, members: group.urls.flatMap((url) => byUrl.get(url) ?? []), children: [], count: 0
  }]))
  const roots: GroupEntry<T>[] = []
  for (const entry of groups.values()) {
    const parent = entry.group.parentId ? groups.get(entry.group.parentId) : undefined
    if (parent) parent.children.push(entry)
    else roots.push(entry)
  }
  const count = (entry: GroupEntry<T>): number => entry.count = entry.members.length + entry.children.reduce((sum, child) => sum + count(child), 0)
  roots.forEach(count)
  return roots
}

/** Top-level bar entries: ordered tokens first, then every remaining ungrouped bookmark in its saved order. */
export function resolveBar<T extends { url: string }>(items: T[], layout: BookmarkLayout): BarEntry<T>[] {
  const byUrl = new Map(items.map((item) => [item.url, item]))
  const grouped = new Set(layout.groups.flatMap((group) => group.urls))
  const entries: BarEntry<T>[] = []
  const placed = new Set<string>()
  const roots = new Map(resolveGroups(items, layout).map((entry) => [entry.token, entry]))
  for (const token of layout.bar) {
    if (token.startsWith("g:")) {
      const group = roots.get(token)
      if (group) entries.push(group)
    } else {
      const item = byUrl.get(token.slice(2))
      if (item && !grouped.has(item.url)) entries.push({ kind: "bookmark", token, item })
    }
    placed.add(token)
  }
  for (const item of items) if (!grouped.has(item.url) && !placed.has(bookmarkToken(item.url))) entries.push({ kind: "bookmark", token: bookmarkToken(item.url), item })
  return entries
}

const withoutUrl = (layout: BookmarkLayout, url: string): BookmarkLayout => ({
  ...layout,
  groups: layout.groups.map((group) => ({ ...group, urls: group.urls.filter((item) => item !== url) })),
  bar: layout.bar.filter((token) => token !== bookmarkToken(url))
})
const insertAt = (list: string[], token: string, before?: string) => {
  const index = before ? list.indexOf(before) : -1
  return index < 0 ? [...list, token] : [...list.slice(0, index), token, ...list.slice(index)]
}

/** Puts a bookmark on the bar, before another bar token when given (also used to reorder and to pull it out of a group). */
export function moveToBar(layout: BookmarkLayout, url: string, before?: string): BookmarkLayout {
  const cleared = withoutUrl(layout, url)
  if (layout.groups.some((group) => group.urls.includes(url))) cleared.autoGroupExcluded = [...new Set([...(cleared.autoGroupExcluded ?? []), url])]
  return { ...cleared, bar: insertAt(cleared.bar.filter((token) => token !== bookmarkToken(url)), bookmarkToken(url), before === bookmarkToken(url) ? undefined : before) }
}
export function moveGroupOnBar(layout: BookmarkLayout, groupId: string, before?: string): BookmarkLayout {
  if (!layout.groups.some((group) => group.id === groupId)) return layout
  const token = groupToken(groupId)
  return { ...layout, groups: layout.groups.map((group) => group.id === groupId && group.parentId ? { ...group, parentId: undefined } : group), bar: insertAt(layout.bar.filter((item) => item !== token), token, before === token ? undefined : before) }
}
export function moveGroupToGroup(layout: BookmarkLayout, id: string, parentId: string): BookmarkLayout {
  const groups = new Map(layout.groups.map((group) => [group.id, group]))
  if (!groups.has(id) || !groups.has(parentId) || groups.get(id)?.parentId === parentId || hasAncestorCycle(groups, id, parentId)) return layout
  return { ...layout, bar: layout.bar.filter((token) => token !== groupToken(id)), groups: layout.groups.map((group) => group.id === id ? { ...group, parentId } : group) }
}
export function moveToGroup(layout: BookmarkLayout, url: string, groupId: string): BookmarkLayout {
  if (!layout.groups.some((group) => group.id === groupId)) return layout
  const cleared = withoutUrl(layout, url)
  const groups = cleared.groups.map((group) => (group.id === groupId ? { ...group, urls: [...group.urls, url] } : group))
  if (!cleared.autoGroupExcluded?.includes(url)) return { ...cleared, groups }
  return { ...cleared, groups, autoGroupExcluded: cleared.autoGroupExcluded.filter((item) => item !== url) }
}
export function moveOutOfGroup(layout: BookmarkLayout, url: string, groupId: string): BookmarkLayout {
  const parent = layout.groups.find((group) => group.id === groupId && group.urls.includes(url))?.parentId
  return parent ? moveToGroup(layout, url, parent) : moveToBar(layout, url)
}
export function createGroup(layout: BookmarkLayout, name: string, id = crypto.randomUUID(), urls: string[] = []): BookmarkLayout {
  let next: BookmarkLayout = { ...layout, groups: [...layout.groups, { id, name: name.trim().slice(0, MAX_GROUP_NAME) || "新分组", urls: [] }], bar: [...layout.bar, groupToken(id)] }
  for (const url of urls) next = moveToGroup(next, url, id)
  return next
}
export function createSubgroup(layout: BookmarkLayout, parentId: string, name: string, id = crypto.randomUUID()): BookmarkLayout {
  if (!layout.groups.some((group) => group.id === parentId)) return layout
  return moveGroupToGroup(createGroup(layout, name, id), id, parentId)
}
export const renameGroup = (layout: BookmarkLayout, id: string, name: string): BookmarkLayout => ({ ...layout, groups: layout.groups.map((group) => (group.id === id ? { ...group, name: name.trim().slice(0, MAX_GROUP_NAME) || group.name } : group)) })
/** Preserve direct bookmarks and child groups at the deleted folder's parent level. */
export function deleteGroup(layout: BookmarkLayout, id: string): BookmarkLayout {
  const group = layout.groups.find((item) => item.id === id)
  if (!group) return layout
  const index = layout.bar.indexOf(groupToken(id))
  const restored = group.parentId ? [] : [...layout.groups.filter((item) => item.parentId === id).map((item) => groupToken(item.id)), ...group.urls.map(bookmarkToken)]
  const bar = layout.bar.filter((token) => token !== groupToken(id))
  const groups = layout.groups.filter((item) => item.id !== id).map((item) => {
    if (item.id === group.parentId) return { ...item, urls: [...item.urls, ...group.urls] }
    if (item.parentId === id) return { ...item, parentId: group.parentId }
    return item
  })
  const excluded = !group.parentId && group.urls.length ? [...new Set([...(layout.autoGroupExcluded ?? []), ...group.urls])] : layout.autoGroupExcluded
  return { groups, bar: index < 0 ? [...bar, ...restored] : [...bar.slice(0, index), ...restored, ...bar.slice(index)], ...(excluded?.length ? { autoGroupExcluded: excluded } : {}) }
}

/** Group loose bookmarks only. The hostname is kept separately so folders can be renamed. */
export function groupBookmarksByDomain(layout: BookmarkLayout): BookmarkLayout {
  const excluded = new Set(layout.autoGroupExcluded)
  const loose = new Map<string, string[]>()
  for (const token of layout.bar) {
    if (!token.startsWith("b:")) continue
    const url = token.slice(2)
    if (excluded.has(url)) continue
    try {
      const page = new URL(url)
      if (page.protocol !== "https:" && page.protocol !== "http:") continue
      const domain = page.hostname.toLowerCase().replace(/\.$/, "")
      const matches = loose.get(domain)
      if (matches) matches.push(url)
      else loose.set(domain, [url])
    } catch { /* Skip invalid URLs in legacy data. */ }
  }
  const candidates = new Map(layout.groups.filter((group) => group.domain).map((group) => [group.domain, group]))
  let next = layout
  for (const [domain, urls] of loose) {
    const existing = candidates.get(domain)
    if (!existing && urls.length < 2) continue
    let id = existing?.id ?? `domain:${domain}`
    if (!existing) {
      while (next.groups.some((group) => group.id === id)) id += ":"
      next = { ...next, groups: [...next.groups, { id, domain, name: domain, urls: [] }], bar: insertAt(next.bar, groupToken(id), bookmarkToken(urls[0])) }
    }
    const moved = new Set(urls.map(bookmarkToken))
    next = { ...next, bar: next.bar.filter((token) => !moved.has(token)), groups: next.groups.map((group) => group.id === id ? { ...group, urls: [...group.urls, ...urls] } : group) }
  }
  return next
}
