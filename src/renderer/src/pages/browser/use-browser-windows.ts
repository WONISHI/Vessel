import { toast } from "@/components/ui/sonner"
import { PRIVATE_TABS_KEY, privateTabSnapshot, restorePrivateTabs } from "./private-tab-recovery"
import { getBrowserDefaultZoom, subscribeBrowserDefaultZoom } from "./default-zoom"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react"
import { newTab, type Tab } from "./components/index-shared"
import { pinnedTabsFirst } from "./tab-order"
import { getStandaloneBrowserState } from "./standalone-state"

type WindowTabs = { tabs: Tab[]; active: string; partition: string }
type Windows = { user: WindowTabs; private?: WindowTabs; incognito: boolean }

/** Keep both windows alive, but expose and persist only the appropriate collection. */
export function useBrowserWindows(initial: { tabs: Tab[]; activeId: string }, visible = true) {
  const standalone = getStandaloneBrowserState()
  const [windows, render] = useState<Windows>(() => {
    const user = { tabs: pinnedTabsFirst(initial.tabs), active: initial.activeId, partition: "persist:vessel-browser" }
    if (!standalone?.privatePartition) return { user, incognito: false }
    const blank = newTab()
    return { user: { tabs: [blank], active: blank.id, partition: "persist:vessel-browser" }, private: { ...user, partition: standalone.privatePartition }, incognito: true }
  })
  const current = useRef(windows)
  const recoveryPending = useRef(false)
  const recoveryToast = useRef<string | number | undefined>(undefined)
  const showRecovery = useRef<(() => void) | undefined>(undefined)
  const pageVisible = useRef(visible)
  const hideRecovery = useCallback(() => {
    const id = recoveryToast.current
    // Invalidate before dismissing: hiding a page must not decline recovery.
    recoveryToast.current = undefined
    if (id !== undefined) toast.dismiss(id)
  }, [])
  useLayoutEffect(() => {
    pageVisible.current = visible
    if (!visible || !windows.incognito) hideRecovery()
  }, [visible, windows.incognito, hideRecovery])
  const savePrivate = useCallback((value: WindowTabs | undefined) => {
    if (!value || standalone) return
    void window.electronAPI.localState?.set(PRIVATE_TABS_KEY, privateTabSnapshot(value.tabs, value.active)).catch(error => {
      console.error("保存无痕标签失败", error)
      toast.error("保存无痕标签失败")
    })
  }, [standalone])
  useEffect(() => {
    if (!recoveryPending.current) savePrivate(windows.private)
  }, [windows.private, savePrivate])
  const pending = useRef(false)
  const mounted = useRef(true)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    mounted.current = true
    clearTimeout(closeTimer.current)
    return () => {
      mounted.current = false
      hideRecovery()
      const close = window.electronAPI.closeBrowserPrivateSession
      closeTimer.current = setTimeout(() => {
        if (current.current.private) void close().catch(console.error)
      }, 0)
    }
  }, [hideRecovery])
  const change = useCallback((update: (value: Windows) => Windows) => {
    current.current = update(current.current)
    render(current.current)
  }, [])
  const setTabs = useCallback((update: SetStateAction<Tab[]>, opener?: string) => change(value => {
    const key = opener ? value.private?.tabs.some(tab => tab.id === opener) ? "private" : "user" : value.incognito ? "private" : "user"
    const target = value[key]
    if (!target) return value
    const tabs = pinnedTabsFirst(typeof update === "function" ? update(target.tabs) : update)
    return { ...value, [key]: { ...target, tabs } }
  }), [change])
  const setAllTabs = useCallback((update: (tabs: Tab[]) => Tab[]) => change(value => ({ ...value,
    user: { ...value.user, tabs: update(value.user.tabs) },
    private: value.private && { ...value.private, tabs: update(value.private.tabs) }
  })), [change])
  useEffect(() => {
    const apply = (next: number, old: number) => setAllTabs(tabs => tabs.map(tab => tab.zoom === old || !tab.url ? { ...tab, zoom: next } : tab))
    const currentDefault = getBrowserDefaultZoom()
    if (currentDefault !== 1) apply(currentDefault, 1)
    return subscribeBrowserDefaultZoom(apply)
  }, [setAllTabs])
  const setActiveId = useCallback((id: string) => change(value => {
    const key = value.private?.tabs.some(tab => tab.id === id) ? "private" : "user"
    const target = value[key]
    if (!target?.tabs.some(tab => tab.id === id)) return value
    return { ...value, incognito: key === "private", [key]: { ...target, active: id } }
  }), [change])
  const enterIncognito = useCallback(async (commit: (apply: () => void) => Promise<void> = async apply => { apply() }) => {
    if (pending.current) return
    if (current.current.private) {
      await commit(() => {
        change(value => ({ ...value, incognito: true }))
        showRecovery.current?.()
      })
      return
    }
    pending.current = true
    try {
      const saved = await window.electronAPI.localState?.get<unknown>(PRIVATE_TABS_KEY).catch(error => {
        console.error("读取无痕标签失败", error)
        toast.error("读取上次无痕标签失败")
        return null
      })
      const recovery = restorePrivateTabs(saved)
      const partition = await window.electronAPI.createBrowserPrivateSession()
      if (!mounted.current) { await window.electronAPI.closeBrowserPrivateSession(); return }
      const tab = newTab()
      let committed = false
      try {
        await commit(() => {
          if (!mounted.current) return
          recoveryPending.current = Boolean(recovery)
          change(value => ({ ...value, private: { tabs: [tab], active: tab.id, partition }, incognito: true }))
          committed = true
          if (recovery) {
            const finish = (restore: boolean) => {
              if (!mounted.current || current.current.private?.partition !== partition || !recoveryPending.current) return
              recoveryPending.current = false
              showRecovery.current = undefined
              hideRecovery()
              if (restore) change(value => {
                const target = value.private!
                const untouched = target.tabs.length === 1 && !target.tabs[0].url
                return { ...value, private: { ...target, tabs: pinnedTabsFirst([...(untouched ? [] : target.tabs), ...recovery.tabs]), active: recovery.active } }
              })
              savePrivate(current.current.private)
            }
            showRecovery.current = () => {
              if (!mounted.current || !pageVisible.current || !current.current.incognito || !recoveryPending.current || recoveryToast.current !== undefined) return
              const id = toast("是否恢复上次的无痕标签？", {
                description: `上次保留了 ${recovery.tabs.length} 个标签；恢复后会重新加载页面。`,
                duration: Infinity,
                className: "vessel-browser-save-toast",
                action: { label: "恢复", onClick: () => finish(true) },
                cancel: { label: "不恢复", onClick: () => finish(false) },
                onDismiss: () => {
                  if (recoveryToast.current === id) finish(false)
                }
              })
              recoveryToast.current = id
            }
            showRecovery.current()
          }
        })
      } finally {
        if (!committed) await window.electronAPI.closeBrowserPrivateSession()
      }
    } finally { pending.current = false }
  }, [change, savePrivate, hideRecovery])
  const switchUserWindow = useCallback(() => change(value => ({ ...value, incognito: false })), [change])
  const closeIncognito = useCallback(async () => {
    if (pending.current || !current.current.private) return
    pending.current = true
    try {
      await window.electronAPI.closeBrowserPrivateSession()
      recoveryPending.current = false
      showRecovery.current = undefined
      hideRecovery()
      await window.electronAPI.localState?.set(PRIVATE_TABS_KEY, null)
      change(value => ({ user: value.user, incognito: false }))
    } finally { pending.current = false }
  }, [change, hideRecovery])
  const selected = windows.incognito ? windows.private! : windows.user
  return { tabs: selected.tabs, active: selected.active, setTabs, setAllTabs, setActiveId,
    allTabs: [...windows.user.tabs, ...(windows.private?.tabs || [])], userWindow: windows.user,
    privateWindow: windows.private, incognito: windows.incognito, enterIncognito, switchUserWindow, closeIncognito }
}
