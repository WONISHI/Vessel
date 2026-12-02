import { newTab, type Tab } from "./components/index-shared"

// Device-local metadata only; never reuse the old private partition or page storage.
export const PRIVATE_TABS_KEY = "browser-private-tabs"
type Snapshot = { tabs: { id: string; url: string; title: string; pinned: boolean }[]; active: string }
export function privateTabSnapshot(tabs: Tab[], active: string): Snapshot | null {
  const saved = tabs.filter(tab => !tab.picker && /^https?:\/\//i.test(tab.url)).map(tab => ({ id: tab.id, url: tab.url, title: tab.title, pinned: Boolean(tab.pinned) }))
  return saved.length ? { tabs: saved, active } : null
}
export function restorePrivateTabs(value: unknown): { tabs: Tab[]; active: string } | undefined {
  if (!value || typeof value !== "object") return
  const saved = value as Partial<Snapshot>
  if (!Array.isArray(saved.tabs)) return
  let active = ""
  const tabs = saved.tabs.filter(tab => tab && typeof tab.url === "string" && /^https?:\/\//i.test(tab.url)).map(tab => {
    const restored = { ...newTab(), url: tab.url, title: typeof tab.title === "string" ? tab.title : "正在加载…", pinned: tab.pinned === true, loading: true }
    if (tab.id === saved.active) active = restored.id
    return restored
  })
  if (tabs.length) return { tabs, active: active || tabs[0].id }
  return undefined
}
