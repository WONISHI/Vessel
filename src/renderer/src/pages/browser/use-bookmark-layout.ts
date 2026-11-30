import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "@/components/ui/sonner"
import { normalizeLayout, type BookmarkLayout } from "./components/bookmark-bar/components/bookmark-layout"

const KEY = "browser-bookmark-layout"

/** Groups and bar order live beside the flat bookmark list, in app state, so import and sync of bookmarks stay untouched. */
export function useBookmarkLayout(bookmarks: { url: string }[], ready: boolean) {
  const [raw, setRaw] = useState<unknown>(null)
  const loaded = useRef(false)
  const persisted = useRef("")
  const urls = useMemo(() => bookmarks.map((item) => item.url), [bookmarks])
  const layout = useMemo(() => normalizeLayout(raw, urls), [raw, urls])

  useEffect(() => {
    if (!ready) return
    let alive = true
    void window.electronAPI.getAppState<unknown>(KEY).then((value) => {
      if (!alive) return
      persisted.current = JSON.stringify(value ?? null)
      loaded.current = true
      setRaw(value ?? null)
    }).catch((error) => { loaded.current = true; if (alive) toast.error("读取书签分组失败", { description: String(error) }) })
    return () => { alive = false }
  }, [ready])

  useEffect(() => {
    // Only a loaded layout is ever written, and only once the bookmark list itself has loaded (otherwise it would prune everything).
    if (!ready || !loaded.current || !urls.length) return
    const serialized = JSON.stringify(layout)
    if (serialized === persisted.current) return
    const timer = setTimeout(() => {
      void window.electronAPI.setAppState(KEY, layout).then(() => { persisted.current = serialized })
        .catch((error) => toast.error("保存书签分组失败", { description: String(error) }))
    }, 400)
    return () => clearTimeout(timer)
  }, [layout, ready, urls.length])

  const editLayout = useCallback((edit: (current: BookmarkLayout) => BookmarkLayout) => setRaw((current: unknown) => edit(normalizeLayout(current, urls))), [urls])
  return { layout, editLayout }
}
