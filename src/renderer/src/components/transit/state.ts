import type { BrowserDevice } from "@vessel/type"
import { useSyncExternalStore } from "react"
import { TRANSIT_STATE_KEY } from "../../../../shared/transit-state"
export interface TransitItem {
  id: string
  kind: "url" | "text" | "file"
  root?: string
  preview?: { device: BrowserDevice; scale: number }
  title: string
  content: string
}
let items: TransitItem[] = []
try {
  const saved: unknown = JSON.parse(localStorage.getItem(TRANSIT_STATE_KEY) || "[]")
  if (Array.isArray(saved))
    items = saved.filter((x): x is TransitItem => x && typeof x.id === "string" && typeof x.title === "string" && typeof x.content === "string" && (x.kind === "text" || (x.kind === "file" && typeof x.root === "string") || (x.kind === "url" && /^https?:\/\//i.test(x.content))))
} catch {
  /* Start with an empty list if storage is invalid. */
}
let state = { items, selected: null as string | null }
const listeners = new Set<() => void>()

/** Refreshes the current state. */
function update(next: typeof state) {
  state = next
  listeners.forEach((fn) => fn())
}

/** Provides the transit hook. */
export function useTransit() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    () => state
  )
}

/** Selects transit. */
export function selectTransit(id: string | null) {
  update({ ...state, selected: id })
}

/** Saves save. */
function save(next: TransitItem[]) {
  localStorage.setItem(TRANSIT_STATE_KEY, JSON.stringify(next))
  update({ items: next, selected: next.some((i) => i.id === state.selected) ? state.selected : null })
}

/** Deletes transit. */
export function deleteTransit(id: string) {
  save(state.items.filter((i) => i.id !== id))
}

/** Update the fragment in place, preserving its title, position and current selection. */
export function updateTransitText(id: string, content: string) {
  if (content.length > 1_000_000) throw new Error("文本不能超过 1,000,000 个字符")
  if (!state.items.some(item => item.id === id && item.kind === "text")) throw new Error("中转文本已被移除")
  const items = state.items.map(item => item.id === id ? { ...item, content } : item)
  try { save(items) }
  catch (error) { update({ ...state, items }); throw error } // Keep the editable copy if persistent storage is full.
}

/** Adds transit. */
export function addTransit(raw: string, title?: string, preview?: TransitItem["preview"]) {
  const content = raw.trim()
  if (!content) throw new Error("剪贴板中没有文字或链接")
  if (content.length > 1_000_000) throw new Error("剪贴板内容过大，请缩短后重试")
  const existing = state.items.find((i) => i.content === content && JSON.stringify(i.preview) === JSON.stringify(preview))
  if (existing) {
    selectTransit(existing.id)
    return
  }
  let url: URL | undefined
  try {
    const parsed = new URL(content)
    if (["https:", "http:"].includes(parsed.protocol)) url = parsed
  } catch {
    /* Plain text. */
  }
  const item: TransitItem = { id: crypto.randomUUID(), kind: url ? "url" : "text", preview, title: title || (url ? url.hostname : content.split(/\r?\n/)[0].slice(0, 80)), content }
  save([...state.items, item])
  selectTransit(item.id)
}

/** Adds transit file. */
export function addTransitFile(root: string, path: string, title: string) {
  const existing = state.items.find((item) => item.kind === "file" && item.content === path)
  if (existing) {
    selectTransit(existing.id)
    return
  }
  const item: TransitItem = { id: crypto.randomUUID(), kind: "file", root, content: path, title }
  save([...state.items, item])
  selectTransit(item.id)
}
