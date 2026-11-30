import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react'
import { toast } from '@/components/ui/sonner'
import { shortcuts } from './components/index-shared'

export type BrowserBookmark = { url: string; title: string; favicon?: string }
const key = 'browser-bookmarks'
const migrationKey = 'browser-bookmarks-database-migrated-v1'
const valid = (value: unknown): BrowserBookmark[] => Array.isArray(value) ? value.filter(item => item && typeof item.url === 'string' && /^https?:\/\//i.test(item.url) && typeof item.title === 'string') : []
const snapshot = (items: BrowserBookmark[]) => JSON.stringify(items.map(({ url, title }) => ({ url, title })))
type IconSource = { url: string; favicon?: string; loading?: boolean }
const validIcon = (value?: string): value is string => typeof value === 'string' && value.length <= 65536 && /^(https?:\/\/|data:image\/)/i.test(value)
function origin(url: string) { try { return new URL(url).origin } catch { return '' } }
function cachedBookmarks() {
  try { return valid(JSON.parse(localStorage.getItem(key) || '[]')) } catch { return [] }
}
/** Merge icon metadata only; database URLs, titles, order and deletions remain authoritative. */
function withIcons(items: BrowserBookmark[], sources: IconSource[], replace = false) {
  let changed = false
  const next = items.map(item => {
    if (!replace && validIcon(item.favicon)) return item
    const source = sources.find(source => source.url === item.url && validIcon(source.favicon))
      ?? sources.find(source => origin(source.url) === origin(item.url) && validIcon(source.favicon))
    if (!source?.favicon || source.favicon === item.favicon) return item
    changed = true
    return { ...item, favicon: source.favicon }
  })
  return changed ? next : items
}

/** The active database is authoritative; browser storage is only a legacy local migration source. */
export function useBrowserBookmarks(tabs: IconSource[] = [], privateWindow = false) {
  const [bookmarks, update] = useState<BrowserBookmark[]>([])
  const [ready, setReady] = useState(false)
  const initialized = useRef(false), persisted = useRef(''), pending = useRef(0)
  const migratingLocal = useRef(false)
  useEffect(() => {
    let active = true
    const api = window.electronAPI
    const off = api.onBrowserBookmarksUpdated?.(items => {
      if (!active || !initialized.current || pending.current) return
      const next = valid(items)
      persisted.current = snapshot(next)
      update(withIcons(next, cachedBookmarks()))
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
      persisted.current = snapshot(stored)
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
    if (value === persisted.current) { migrated(); return }
    pending.current++
    void window.electronAPI.syncBrowserBookmarks(bookmarks).then(() => { persisted.current = value; migrated() })
      .catch(error => toast.error('保存书签失败，请重试', { description: String(error) }))
      .finally(() => { pending.current-- })
  }, [bookmarks, ready])
  useEffect(() => {
    // Never persist icons discovered by an incognito session into normal bookmarks.
    const sources = tabs.filter(tab => !tab.loading && validIcon(tab.favicon))
    if (!ready || privateWindow || !sources.length) return
    let active = true
    queueMicrotask(() => { if (active) update(current => withIcons(current, sources, true)) })
    return () => { active = false }
  }, [tabs, privateWindow, ready, bookmarks])
  useEffect(() => {
    const receiveIcons = (event: StorageEvent) => {
      if (event.key === key && initialized.current) update(current => withIcons(current, cachedBookmarks(), true))
    }
    window.addEventListener('storage', receiveIcons)
    return () => window.removeEventListener('storage', receiveIcons)
  }, [])
  const setBookmarks = useCallback((action: SetStateAction<BrowserBookmark[]>) => {
    if (initialized.current) update(action)
  }, [])
  const removeBookmark = useCallback((url: string) => setBookmarks(items => items.filter(item => item.url !== url)), [setBookmarks])
  const resetBookmarks = useCallback(() => setBookmarks(shortcuts), [setBookmarks])
  const importBookmarks = useCallback((incoming: BrowserBookmark[]) => setBookmarks(items => {
    const known = new Set(items.map(item => item.url))
    const fresh = valid(incoming).filter(item => !known.has(item.url) && known.add(item.url))
    return fresh.length ? [...items, ...fresh] : items
  }), [setBookmarks])
  return { bookmarks, setBookmarks, removeBookmark, resetBookmarks, importBookmarks, bookmarksReady: ready }
}
