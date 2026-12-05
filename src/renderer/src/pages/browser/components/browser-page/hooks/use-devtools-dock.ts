import { useCallback, useEffect, useRef, useState } from "react"

const DOCK_KEY = "browser-devtools-dock"
const validDock = (value: unknown): value is string => typeof value === "string" && ["top", "bottom", "left", "right", "detached"].includes(value)

/** Restore the device-local dock preference without overwriting changes made during startup. */
export function useDevtoolsDock() {
  const [dock, renderDock] = useState("bottom")
  const changed = useRef(false)
  useEffect(() => {
    let cancelled = false
    const restore = async () => {
      try {
        const saved = await window.electronAPI.localState.get<unknown>(DOCK_KEY)
        if (cancelled || changed.current) return
        if (validDock(saved)) {
          renderDock(saved)
          return
        }
        const legacy = localStorage.getItem(DOCK_KEY)
        const initial = validDock(legacy) ? legacy : "bottom"
        renderDock(initial)
        await window.electronAPI.localState.set(DOCK_KEY, initial)
        localStorage.removeItem(DOCK_KEY)
      } catch (error) {
        console.error("读取控制台停靠位置失败", error)
      }
    }
    void restore()
    return () => { cancelled = true }
  }, [])
  const setDock = useCallback((value: string) => {
    if (!validDock(value)) return
    changed.current = true
    renderDock(value)
    void window.electronAPI.localState.set(DOCK_KEY, value).catch(error => console.error("保存控制台停靠位置失败", error))
  }, [])
  return [dock, setDock] as const
}
