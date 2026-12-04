import { useEffect, useRef, useState } from "react"
import { Pin, PinOff } from "lucide-react"
import { toast } from "@/components/ui/sonner"

/** Native window level, independent of pinned browser tabs and other windows. */
export function BrowserWindowPin() {
  const [pinned, setPinned] = useState<boolean>()
  const [pending, setPending] = useState(false)
  const changing = useRef(false)
  useEffect(() => {
    let alive = true
    // Read the native state after renderer reloads, rather than assuming unpinned.
    void window.electronAPI?.getBrowserWindowPinned?.().then(value => {
      if (alive) setPinned(value)
    }).catch(console.error)
    return () => { alive = false }
  }, [])
  const toggle = async () => {
    if (pinned === undefined || changing.current) return
    changing.current = true
    setPending(true)
    try { setPinned(await window.electronAPI.setBrowserWindowPinned(!pinned)) }
    catch (error) { toast.error("切换窗口置顶失败", { description: error instanceof Error ? error.message : String(error) }) }
    finally { changing.current = false; setPending(false) }
  }
  const Icon = pinned ? PinOff : Pin
  const label = pinned ? "取消窗口置顶" : "窗口置顶"
  return <button type="button" aria-label={label} data-title={label} aria-pressed={pinned === true} aria-busy={pending} disabled={pinned === undefined || pending} onClick={() => { void toggle() }}
    className={`flex size-6 shrink-0 items-center justify-center rounded disabled:opacity-50 ${pinned ? "bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-400" : "text-stone-500 hover:bg-stone-200 dark:text-stone-400 dark:hover:bg-white/10"}`}>
    <Icon className="size-4" />
  </button>
}
