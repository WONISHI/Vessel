import { useSyncExternalStore } from "react"

type ColorDraft = { rgba: number[]; draft: string; rgbaDraft: string; error: string }
let current: ColorDraft = { rgba: [22, 163, 74, 100], draft: "", rgbaDraft: "", error: "" }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const snapshot = () => current

// 路由页和顶部工具覆盖层都会卸载工具组件。仅保留几项窗口内草稿，不保留 DOM/滑块监听器，
// 也不写入磁盘。输入时立即更新，尚未失焦或未通过校验的文字同样能在返回时恢复。
export function updateColorDraft(patch: Partial<ColorDraft>) {
  current = { ...current, ...patch }
  listeners.forEach(listener => listener())
}

export function useColorDraft() {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
