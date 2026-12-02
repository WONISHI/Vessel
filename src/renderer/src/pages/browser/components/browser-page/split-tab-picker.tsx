import { BrowserFavicon } from "@/components/browser-favicon"
import type { Tab } from "@/pages/browser/components/index-shared"
import { Plus, X } from "lucide-react"

const hostOf = (url: string) => {
  try { return new URL(url).host || url } catch { return url }
}

/** Right-hand pane of a new split view: choose which open tab to show beside the current one. */
export function SplitTabPicker({ tabs, onPick, onNew, onClose }: { tabs: Tab[]; onPick: (id: string) => void; onNew: () => void; onClose: () => void }) {
  return (
    <div data-split-tab-picker className="absolute inset-0 flex items-center justify-center bg-[color-mix(in_srgb,var(--browser-site-color,#16a34a)_9%,#f5f5f4)] dark:bg-[#1f2328]">
      <button type="button" aria-label="关闭拆分视图" data-title="关闭拆分视图" className="absolute right-3 top-3 grid size-7 place-items-center rounded-full text-stone-500 hover:bg-black/10 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-white/10" onClick={onClose}><X className="size-4" /></button>
      <div role="listbox" aria-label="选择标签页" className="w-[min(92%,400px)] rounded-2xl bg-white p-2 shadow-[0_8px_30px_rgba(0,0,0,.08)] dark:bg-[#2a2f36]">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="option" aria-selected={false} onClick={() => onPick(item.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-stone-200/70 dark:hover:bg-white/10">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-stone-100 dark:bg-white/10"><BrowserFavicon url={item.url} favicon={item.favicon} candidates={item.faviconCandidates} brand={item.faviconBrand} revision={item.faviconRevision} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-stone-800 dark:text-stone-100">{item.title || hostOf(item.url) || "新标签页"}</span>
              <span className="block truncate text-xs text-stone-500">{item.url ? hostOf(item.url) : "新标签页"}</span>
            </span>
          </button>
        ))}
        <button type="button" onClick={onNew} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-stone-600 hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-white/10">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-stone-100 dark:bg-white/10"><Plus className="size-4" /></span>
          打开新标签页
        </button>
      </div>
    </div>
  )
}
