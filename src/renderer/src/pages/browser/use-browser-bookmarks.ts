import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react'
import { toast } from '@/components/ui/sonner'
import type { BrowserBookmark } from '@vessel/type'
import { shortcuts } from './components/index-shared'
import { isSiteIcon as validIcon } from '../../../../shared/site-icon'

const key = 'browser-bookmarks'
const migrationKey = 'browser-bookmarks-database-migrated-v1'
function valid(value: unknown): BrowserBookmark[] {
  if (!Array.isArray(value)) return []
  return value.filter(item => item && typeof item.url === 'string' && /^https?:\/\//i.test(item.url) && typeof item.title === 'string')
    .map(({ url, title, favicon }) => ({ url, title, ...(validIcon(favicon) ? { favicon } : {}) }))
}
const snapshot = (items: BrowserBookmark[], withFavicon = true) => JSON.stringify(items.map(({ url, title, favicon }) => ({ url, title, favicon: withFavicon ? favicon : undefined })))
type IconSource = { url: string; favicon?: string; loading?: boolean }
function origin(url: string) { try { return new URL(url).origin } catch { return '' } }
function iconPageKey(url: string) { try { const page = new URL(url); page.hash = ''; return page.href } catch { return url } }
function cachedBookmarks() {
  try { return valid(JSON.parse(localStorage.getItem(key) || '[]')) } catch { return [] }
}
/** Merge icon metadata only; database URLs, titles, order and deletions remain authoritative. */
function withIcons(items: BrowserBookmark[], sources: IconSource[], replace = false) {
  const byPage = new Map<string, string>(), byOrigin = new Map<string, string>()
  for (const { url, favicon } of sources) {
    if (!validIcon(favicon)) continue
    byPage.set(iconPageKey(url), favicon)
    const host = origin(url)
    if (host && !byOrigin.has(host)) byOrigin.set(host, favicon)
  }
  let changed = false
  const next = items.map(item => {
    if (!replace && validIcon(item.favicon)) return item
    const favicon = byPage.get(iconPageKey(item.url)) ?? (validIcon(item.favicon) ? undefined : byOrigin.get(origin(item.url)))
    if (!favicon || favicon === item.favicon) return item
    changed = true
    return { ...item, favicon }
  })
  return changed ? next : items
}

/** The active database is authoritative; browser storage is only a legacy local migration source. */
export function useBrowserBookmarks(tabs: IconSource[] = [], privateWindow = false) {
  const [bookmarks, update] = useState<BrowserBookmark[]>([])
  const [ready, setReady] = useState(false)
  const initialized = useRef(false), persisted = useRef<BrowserBookmark[]>([]), pending = useRef(0)
  const saving = useRef(Promise.resolve())
  const migratingLocal = useRef(false)
  useEffect(() => {
    let active = true
    const api = window.electronAPI
    const off = api.onBrowserBookmarksUpdated?.(items => {
      if (!active || !initialized.current || pending.current) return
      const next = valid(items)
      persisted.current = next
      update(next)
    })
    void Promise.resolve().then(() => Promise.all([api.getBrowserBookmarks(), api.databaseSync?.status()])).then(([saved, domain]) => {
      if (!active) return
      const stored = valid(saved)
      let next = stored
      if (domain?.source !== 'remote') {
        let cached: unknown
        let migrated = false
        try { migrated = localStorage.getItem(migrationKey) === 'true'; cached = JSON.parse(localStorage.getItem(key) || 'null') } catch { /* Ignore malformed legacy caches. */ }
        if (!migrated) {
          const merged = new Map(stored.map(item => [item.url, item]))
          const legacy = Array.isArray(cached) ? valid(cached) : stored.length ? [] : shortcuts
          for (const item of legacy) if (!merged.has(item.url)) merged.set(item.url, item)
          next = [...merged.values()]
          migratingLocal.current = true
        }
      }
      persisted.current = stored
      initialized.current = true
      update(withIcons(next, cachedBookmarks()))
      setReady(true)
    }).catch(error => { if (active) toast.error('读取书签失败，请重试', { description: String(error) }) })
    return () => { active = false; initialized.current = false; off?.() }
  }, [])
  useEffect(() => {
    if (!ready) return
    try { localStorage.setItem(key, JSON.stringify(bookmarks)) } catch { /* The database remains authoritative. */ }
    const value = snapshot(bookmarks)
    const migrated = () => {
      if (!migratingLocal.current) return
      try { localStorage.setItem(migrationKey, 'true'); migratingLocal.current = false } catch { /* Retry migration on a later launch. */ }
    }
    if (!pending.current && value === snapshot(persisted.current)) { migrated(); return }
    pending.current++
    saving.current = saving.current.then(async () => {
      if (!initialized.current) return
      const previous = persisted.current
      if (value !== snapshot(previous)) {
        if (snapshot(bookmarks, false) === snapshot(previous, false)) {
          const changedIcons = bookmarks.filter((item, index) => validIcon(item.favicon) && item.favicon !== previous[index].favicon)
          if (changedIcons.length) await window.electronAPI.syncBrowserBookmarks(changedIcons, true)
        } else await window.electronAPI.syncBrowserBookmarks(bookmarks)
        persisted.current = bookmarks
      }
      migrated()
    })
      .catch(error => { toast.error('保存书签失败，请重试', { description: String(error) }) })
      .finally(() => { pending.current-- })
  }, [bookmarks, ready])
  useEffect(() => {
    // Never persist icons discovered by an incognito session into normal bookmarks.
    const sources = tabs.filter(tab => !tab.loading && validIcon(tab.favicon))
    if (!ready || privateWindow || !sources.length) return
    let active = true
    queueMicrotask(() => { if (active) update(current => withIcons(current, sources, true)) })
    return () => { active = false }
  }, [tabs, privateWindow, ready])
  const setBookmarks = useCallback((action: SetStateAction<BrowserBookmark[]>) => {
    if (initialized.current) update(action)
  }, [])
  const removeBookmark = useCallback((url: string) => setBookmarks(items => items.filter(item => item.url !== url)), [setBookmarks])
  const resetBookmarks = useCallback(() => setBookmarks(shortcuts), [setBookmarks])
  const rememberBookmarkIcon = useCallback((url: string, favicon: string, previous?: string) => {
    if (privateWindow || !validIcon(favicon) || favicon === previous) return
    setBookmarks(items => {
      const index = items.findIndex(item => item.url === url && item.favicon === previous)
      if (index === -1) return items
      return items.map((item, itemIndex) => itemIndex === index ? { ...item, favicon } : item)
    })
  }, [privateWindow, setBookmarks])
  const importBookmarks = useCallback((incoming: BrowserBookmark[]) => setBookmarks(items => {
    const known = new Set(items.map(item => item.url))
    const fresh = valid(incoming).filter(item => !known.has(item.url) && known.add(item.url))
    return fresh.length ? [...items, ...fresh] : items
  }), [setBookmarks])
  return { bookmarks, setBookmarks, removeBookmark, resetBookmarks, importBookmarks, rememberBookmarkIcon, bookmarksReady: ready }
}
