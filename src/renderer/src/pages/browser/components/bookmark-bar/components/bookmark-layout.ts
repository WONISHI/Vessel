export type BookmarkGroup = { id: string; name: string; urls: string[] }
/** `bar` holds `b:<url>` and `g:<groupId>` tokens in display order; bookmarks missing from it follow in saved order. */
export type BookmarkLayout = { groups: BookmarkGroup[]; bar: string[] }
export type BarEntry<T extends { url: string }> = { kind: "bookmark"; token: string; item: T } | { kind: "group"; token: string; group: BookmarkGroup; members: T[] }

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
    groups.push({ id: group.id, name: group.name.trim().slice(0, MAX_GROUP_NAME) || "未命名分组", urls: members })
  }
  const bar: string[] = []
  const placed = new Set<string>()
  for (const token of Array.isArray(input.bar) ? input.bar : []) {
    if (typeof token !== "string" || placed.has(token)) continue
    if (token.startsWith("g:") ? groups.some((group) => group.id === token.slice(2)) : token.startsWith("b:") && known.has(token.slice(2)) && !used.has(token.slice(2))) { bar.push(token); placed.add(token) }
  }
  // Make the order explicit: ungrouped bookmarks the layout has not seen yet (new or imported) come next, then any unplaced group.
  for (const url of urls) if (!used.has(url) && !placed.has(bookmarkToken(url))) { bar.push(bookmarkToken(url)); placed.add(bookmarkToken(url)) }
  for (const group of groups) if (!placed.has(groupToken(group.id))) bar.push(groupToken(group.id))
  return { groups, bar }
}

/** Top-level bar entries: ordered tokens first, then every remaining ungrouped bookmark in its saved order. */
export function resolveBar<T extends { url: string }>(items: T[], layout: BookmarkLayout): BarEntry<T>[] {
  const byUrl = new Map(items.map((item) => [item.url, item]))
  const grouped = new Set(layout.groups.flatMap((group) => group.urls))
  const entries: BarEntry<T>[] = []
  const placed = new Set<string>()
  for (const token of layout.bar) {
    if (token.startsWith("g:")) {
      const group = layout.groups.find((item) => item.id === token.slice(2))
      if (group) entries.push({ kind: "group", token, group, members: group.urls.flatMap((url) => byUrl.get(url) ?? []) })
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
  return { ...cleared, bar: insertAt(cleared.bar.filter((token) => token !== bookmarkToken(url)), bookmarkToken(url), before === bookmarkToken(url) ? undefined : before) }
}
export function moveGroupOnBar(layout: BookmarkLayout, groupId: string, before?: string): BookmarkLayout {
  const token = groupToken(groupId)
  return { ...layout, bar: insertAt(layout.bar.filter((item) => item !== token), token, before === token ? undefined : before) }
}
export function moveToGroup(layout: BookmarkLayout, url: string, groupId: string): BookmarkLayout {
  if (!layout.groups.some((group) => group.id === groupId)) return layout
  const cleared = withoutUrl(layout, url)
  return { ...cleared, groups: cleared.groups.map((group) => (group.id === groupId ? { ...group, urls: [...group.urls, url] } : group)) }
}
export function createGroup(layout: BookmarkLayout, name: string, id = crypto.randomUUID(), urls: string[] = []): BookmarkLayout {
  let next: BookmarkLayout = { groups: [...layout.groups, { id, name: name.trim().slice(0, MAX_GROUP_NAME) || "新分组", urls: [] }], bar: [...layout.bar, groupToken(id)] }
  for (const url of urls) next = moveToGroup(next, url, id)
  return next
}
export const renameGroup = (layout: BookmarkLayout, id: string, name: string): BookmarkLayout => ({ ...layout, groups: layout.groups.map((group) => (group.id === id ? { ...group, name: name.trim().slice(0, MAX_GROUP_NAME) || group.name } : group)) })
/** Deleting a group keeps its bookmarks: they return to the bar where the group was. */
export function deleteGroup(layout: BookmarkLayout, id: string): BookmarkLayout {
  const group = layout.groups.find((item) => item.id === id)
  if (!group) return layout
  const index = layout.bar.indexOf(groupToken(id))
  const restored = group.urls.map(bookmarkToken)
  const bar = layout.bar.filter((token) => token !== groupToken(id))
  return { groups: layout.groups.filter((item) => item.id !== id), bar: index < 0 ? [...bar, ...restored] : [...bar.slice(0, index), ...restored, ...bar.slice(index)] }
}
