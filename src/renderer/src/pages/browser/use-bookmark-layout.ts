import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "@/components/ui/sonner"
import { groupBookmarksByDomain, normalizeLayout, type BookmarkLayout } from "./components/bookmark-bar/components/bookmark-layout"
import { useBrowserGroupingSetting } from "./use-tab-grouping"

const KEY = "browser-bookmark-layout"

/** Groups and bar order live beside the flat bookmark list, in app state, so import and sync of bookmarks stay untouched. */
export function useBookmarkLayout(bookmarks: { url: string }[], ready: boolean) {
  const [raw, setRaw] = useState<unknown>(null)
  const [loaded, setLoaded] = useState(false)
  const persisted = useRef("")
  const saving = useRef(Promise.resolve())
  const automatic = useBrowserGroupingSetting("browserGroupBookmarksSameDomain", false)
  const urls = useMemo(() => bookmarks.map((item) => item.url), [bookmarks])
  const prepare = useCallback((value: unknown) => {
    const normalized = normalizeLayout(value, urls)
    return loaded && automatic ? groupBookmarksByDomain(normalized) : normalized
  }, [urls, automatic, loaded])
  const layout = useMemo(() => prepare(raw), [prepare, raw])

  useEffect(() => {
    if (!ready) return
    let alive = true
    void window.electronAPI.getAppState<unknown>(KEY).then((value) => {
      if (!alive) return
      persisted.current = JSON.stringify(value ?? null)
      setRaw(value ?? null)
      setLoaded(true)
    }).catch((error) => { if (alive) toast.error("读取书签分组失败", { description: String(error) }) })
    return () => { alive = false }
  }, [ready])

  useEffect(() => {
    if (!ready || !loaded || !automatic) return
    let active = true
    queueMicrotask(() => {
      if (!active) return
      setRaw((value: unknown) => {
        const normalized = normalizeLayout(value, urls)
        const grouped = groupBookmarksByDomain(normalized)
        return grouped === normalized ? value : grouped
      })
    })
    return () => { active = false }
  }, [loaded, ready, automatic, urls])

  useEffect(() => {
    if (!ready || !loaded) return
    const serialized = JSON.stringify(layout)
    saving.current = saving.current.then(async () => {
      if (serialized === persisted.current) return
      await window.electronAPI.setAppState(KEY, layout)
      persisted.current = serialized
    }).catch((error) => { toast.error("保存书签分组失败", { description: String(error) }) })
  }, [layout, loaded, ready])

  const editLayout = useCallback((edit: (current: BookmarkLayout) => BookmarkLayout) => {
    if (ready && loaded) setRaw((current: unknown) => edit(prepare(current)))
  }, [prepare, ready, loaded])
  return { layout, editLayout, layoutReady: ready && loaded }
}
