import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useBrowserBookmarks } from '@/pages/browser/use-browser-bookmarks'
const errors = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui/sonner', () => ({ toast: { error: errors } }))
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); errors.mockClear() })
const custom = [{ url: 'https://custom.example', title: '自定义书签' }]
function fixture(saved: unknown, source = 'remote', tabs: { url: string; favicon?: string }[] = [], privateWindow = false) {
  const sync = vi.fn().mockResolvedValue(undefined)
  let receive!: (items: { url: string; title: string; favicon?: string }[]) => void
  vi.stubGlobal('electronAPI', {
    getBrowserBookmarks: vi.fn().mockResolvedValue(saved), syncBrowserBookmarks: sync,
    databaseSync: { status: vi.fn().mockResolvedValue({ source }) },
    onBrowserBookmarksUpdated: (callback: typeof receive) => { receive = callback; return () => {} }
  })
  const hook = renderHook(() => useBrowserBookmarks(tabs, privateWindow))
  return { ...hook, sync, receive: (items: Parameters<typeof receive>[0]) => receive(items) }
}

it('migrates cached icons without restoring stale titles or deleted bookmarks', async () => {
  const favicon = 'https://cdn.example/logo.svg'
  localStorage.setItem('browser-bookmarks', JSON.stringify([{ ...custom[0], title: '旧标题', favicon }, { url: 'https://deleted.example', title: '已删除', favicon }]))
  const { result, sync } = fixture(custom)
  await waitFor(() => expect(result.current.bookmarks).toEqual([{ ...custom[0], favicon }]))
  await waitFor(() => expect(sync).toHaveBeenCalledExactlyOnceWith([{ ...custom[0], favicon }], true))
})

it('persists the loaded tab icon for same-origin bookmarks and keeps it after database broadcasts', async () => {
  const favicon = 'https://cdn.example/app-icon.svg'
  const { result, sync, receive } = fixture(custom, 'remote', [{ url: 'https://custom.example/login', favicon }])
  await waitFor(() => expect(result.current.bookmarks[0]?.favicon).toBe(favicon))
  expect(JSON.parse(localStorage.getItem('browser-bookmarks')!)[0].favicon).toBe(favicon)
  await waitFor(() => expect(sync).toHaveBeenCalledExactlyOnceWith([{ ...custom[0], favicon }], true))
  await act(async () => {})
  act(() => receive([{ ...custom[0], favicon }]))
  expect(result.current.bookmarks[0].favicon).toBe(favicon)
  expect(sync).toHaveBeenCalledOnce()
})

it('uses the saved icon on first render and patches only missing or replaced icons', async () => {
  const favicon = 'data:image/svg+xml,%3Csvg%2F%3E'
  const saved = [{ ...custom[0], favicon }]
  const { result, sync } = fixture(saved)
  await waitFor(() => expect(result.current.bookmarks).toEqual(saved))
  expect(sync).not.toHaveBeenCalled()
  const replacement = 'https://cdn.example/replacement.svg'
  act(() => result.current.rememberBookmarkIcon(custom[0].url, replacement, favicon))
  await waitFor(() => expect(sync).toHaveBeenCalledExactlyOnceWith([{ ...custom[0], favicon: replacement }], true))
  act(() => result.current.rememberBookmarkIcon(custom[0].url, favicon))
  expect(result.current.bookmarks[0].favicon).toBe(replacement)
})

it('never caches an icon discovered by an incognito tab', async () => {
  const { result } = fixture(custom, 'remote', [{ url: custom[0].url, favicon: 'https://private.example/icon.svg' }], true)
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  expect(result.current.bookmarks[0].favicon).toBeUndefined()
  expect(localStorage.getItem('browser-bookmarks')).not.toContain('private.example')
})

it('reads synced bookmarks from the active database without writing defaults on an empty renderer cache', async () => {
  const { result, sync } = fixture(custom)
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  expect(result.current.bookmarks).toEqual(custom)
  expect(sync).not.toHaveBeenCalled()
})

it('keeps an intentionally empty remote bookmark list and never imports another domain cache', async () => {
  localStorage.setItem('browser-bookmarks', JSON.stringify(custom))
  const { result, sync } = fixture([])
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  expect(result.current.bookmarks).toEqual([])
  expect(sync).not.toHaveBeenCalled()
})

it('migrates custom local bookmarks without requiring any default shortcut to remain', async () => {
  localStorage.setItem('browser-bookmarks', JSON.stringify(custom))
  const { result, sync } = fixture([], 'local')
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  expect(result.current.bookmarks).toEqual(custom)
  await waitFor(() => expect(sync).toHaveBeenCalledExactlyOnceWith(custom))
})

it('preserves an intentionally empty local list on subsequent launches', async () => {
  localStorage.setItem('browser-bookmarks', '[]')
  const { result, sync } = fixture([], 'local')
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  expect(result.current.bookmarks).toEqual([])
  expect(sync).not.toHaveBeenCalled()
})

it('adds legacy bookmarks missing from a populated local database without replacing existing titles', async () => {
  const stored = [{ url: 'https://existing.example', title: '数据库中的名称' }]
  localStorage.setItem('browser-bookmarks', JSON.stringify([{ ...stored[0], title: '旧缓存名称' }, ...custom]))
  const { result, sync } = fixture(stored, 'local')
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  expect(result.current.bookmarks).toEqual([...stored, ...custom])
  await waitFor(() => expect(sync).toHaveBeenCalledExactlyOnceWith([...stored, ...custom]))
  await waitFor(() => expect(localStorage.getItem('browser-bookmarks-database-migrated-v1')).toBe('true'))
})

it('never resurrects deleted bookmarks from a stale cache after migration has completed', async () => {
  localStorage.setItem('browser-bookmarks', JSON.stringify(custom))
  localStorage.setItem('browser-bookmarks-database-migrated-v1', 'true')
  const { result, sync } = fixture([], 'local')
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  expect(result.current.bookmarks).toEqual([])
  expect(sync).not.toHaveBeenCalled()
})

it('saves a bookmark edit once and applies other-window updates without writing them back', async () => {
  const { result, sync, receive } = fixture(custom)
  await waitFor(() => expect(result.current.bookmarksReady).toBe(true))
  act(() => result.current.removeBookmark(custom[0].url))
  await waitFor(() => expect(sync).toHaveBeenCalledExactlyOnceWith([]))
  await act(async () => {})
  act(() => receive(custom))
  expect(result.current.bookmarks).toEqual(custom)
  expect(sync).toHaveBeenCalledOnce()
})

it('never writes bookmarks before initialization completes or after reading fails', async () => {
  const sync = vi.fn()
  let fail!: (error: Error) => void
  const pending = new Promise((_, reject) => { fail = reject })
  vi.stubGlobal('electronAPI', { getBrowserBookmarks: () => pending, syncBrowserBookmarks: sync, databaseSync: { status: async () => ({ source: 'remote' }) } })
  const { result } = renderHook(useBrowserBookmarks)
  act(() => result.current.setBookmarks(custom))
  expect(sync).not.toHaveBeenCalled()
  await act(async () => { fail(new Error('offline')) })
  expect(errors).toHaveBeenCalledWith('读取书签失败，请重试', expect.any(Object))
  expect(result.current.bookmarksReady).toBe(false)
  expect(sync).not.toHaveBeenCalled()
})
