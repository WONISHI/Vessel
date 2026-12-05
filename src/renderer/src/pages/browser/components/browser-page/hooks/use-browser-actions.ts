import { browserNavigationError } from "@/pages/browser/navigation-error"
import { browserDevtoolsViewport, browserPopupOverlapsPane, watchBrowserPopupOverlap } from "@/pages/browser/popup-overlap"
import { newTab, Tab } from "@/pages/browser/components/index-shared"
import { withGuest } from "@/pages/browser/guest-lifecycle"
import { browserURL } from "@/pages/browser/url"
import { matchesShortcut } from "@vessel/utils"
import { useCallback, useEffect, useRef, useState } from "react"
import { useBrowserFind } from "./use-browser-find"
import type { BrowserState } from "@/pages/browser/components/browser-page/hooks/use-browser-state"
import type { BrowserChrome } from "@/pages/browser/use-browser-chrome"
import { useActivityShortcutGuard } from "@/features/activity-dock/context"
import { useActivityFocus } from "@/features/activity-dock/state"
import { usePageFullscreen } from "@/features/layout/page-fullscreen"
import { useBrowserTabShortcuts } from "./use-browser-tab-shortcuts"

/** 页内查找、控制台挂载、导航与标签操作 */
export function useBrowserActions(state: BrowserState, visible: boolean, embedded = false, moving = false) {
  const ownsShortcuts = useActivityShortcutGuard()
  const focusedActivity = useActivityFocus()
  useBrowserTabShortcuts(state, visible && ownsShortcuts(), ownsShortcuts)
  const { tabs, setTabs, setAllTabs, setFindOpen, setFindPosition, setToolbarCollapsed, toolbarCollapsed, browserFullscreen, setBrowserFullscreen, findInput, devtoolsOpen, setDevtoolsOpen, dock, consoleFont, consoleSize, consoleLanguage, devtoolsHost, setActive, setInput, setBookmarks, views, tab, input, setSplit, splitPair } = state
  const [quickControlsOpen, setQuickControlsOpen] = useState(embedded && visible)
  const [wasEmbeddedVisible, setWasEmbeddedVisible] = useState(embedded && visible)
  if (wasEmbeddedVisible !== (embedded && visible)) {
    setWasEmbeddedVisible(embedded && visible)
    if (embedded && visible) setQuickControlsOpen(true)
  }
  const [addressResetVersion, setAddressResetVersion] = useState(0)
  const quickControlsEnabled = visible && (embedded || ownsShortcuts()) && (toolbarCollapsed || browserFullscreen)
  usePageFullscreen(browserFullscreen, !embedded && visible && ownsShortcuts())
  if (quickControlsOpen && !visible) setQuickControlsOpen(false)

  /** Reloads tab. */
  const reloadTab = (id: string) => {
    // Refresh always uses the loaded page, discarding only this tab's unsubmitted
    // address drafts. Background-tab reloads must not interrupt the active input.
    if (id === tab.id) { setInput(null); setAddressResetVersion(version => version + 1) }
    if (tabs.find((item) => item.id === id)?.frozen) { setActive(id); return }
    const view = views.current.get(id)
    if (!view?.isConnected) return
    try {
      void window.electronAPI.reloadBrowserTab(view.getWebContentsId()).catch((error) => console.error("刷新浏览器标签失败", error))
    } catch (error) { console.error("刷新浏览器标签失败", error) }
  }

  useEffect(() => {
    if (!visible) return
    const publish = () => window.dispatchEvent(new CustomEvent<BrowserChrome>("vessel-browser-chrome-state", {
      detail: { toolbarCollapsed, browserFullscreen },
    }))
    publish()
    window.addEventListener("vessel-browser-request-chrome-state", publish)
    return () => window.removeEventListener("vessel-browser-request-chrome-state", publish)
  }, [visible, toolbarCollapsed, browserFullscreen])
  useEffect(() => {
    void window.electronAPI.setBrowserQuickControlsEnabled?.(quickControlsEnabled).catch(console.error)
    if (!quickControlsEnabled) return
    const toggle = () => {
      if (!ownsShortcuts()) return
      setQuickControlsOpen(true)
    }
    const stopNative = window.electronAPI.onBrowserQuickControls?.(toggle)
    const keydown = (event: KeyboardEvent) => {
      if (!ownsShortcuts()) return
      if (event.defaultPrevented || !matchesShortcut(event, "browserQuickControls")) return
      event.preventDefault()
      if (!event.repeat) toggle()
    }
    window.addEventListener("keydown", keydown, true)
    window.addEventListener("vessel-browser-toggle-quick-controls", toggle)
    return () => {
      stopNative?.()
      void window.electronAPI.setBrowserQuickControlsEnabled?.(false).catch(console.error)
      window.removeEventListener("keydown", keydown, true)
      window.removeEventListener("vessel-browser-toggle-quick-controls", toggle)
    }
  }, [quickControlsEnabled, ownsShortcuts])
  const searchPage = useBrowserFind(state, visible)
  useEffect(() => {
    if (!visible) return

    /** Shows show. */
    const show = () => {
      setFindOpen(true)
      requestAnimationFrame(() => {
        findInput.current?.focus()
        findInput.current?.select()
      })
    }

    /** Performs the keydown operation. */
    const keydown = (event: KeyboardEvent) => {
      if (!ownsShortcuts()) return
      if (!event.defaultPrevented && matchesShortcut(event, "pageFullscreen")) {
        event.preventDefault()
        if (!event.repeat) setBrowserFullscreen(value => !value)
        return
      }
      if (!event.defaultPrevented && matchesShortcut(event, "find")) {
        event.preventDefault()
        show()
      }
      if (matchesShortcut(event, "devtools")) {
        event.preventDefault()
        if (!event.repeat) setDevtoolsOpen((open) => !open)
      }
      if (matchesShortcut(event, "refreshBrowser")) {
        event.preventDefault()
        if (!event.repeat) refreshCurrentTab()
      }
    }
    window.addEventListener("keydown", keydown, true)
    const refreshCurrentTab = () => { if (ownsShortcuts()) reloadTab(tab.id) }
    window.addEventListener("vessel-browser-refresh", refreshCurrentTab)


    /** Performs the page find operation. */
    const pageFind = (event: Event) => {
      if (withGuest(views.current.get(tab.id), (guest) => guest.getWebContentsId()) === (event as CustomEvent<number>).detail) show()
    }
    const toggleToolbar = () => setToolbarCollapsed(value => !value)
    const toggleFullscreen = () => setBrowserFullscreen(value => !value)
    const stopFullscreen = ownsShortcuts() ? window.electronAPI.onPageFullscreenShortcut?.(() => { if (ownsShortcuts()) toggleFullscreen() }) : undefined
    const openQuickControls = () => {
      setQuickControlsOpen(true)
    }
    const openFind = () => { setFindPosition(null); show() }
    window.addEventListener("vessel-browser-toggle-toolbar", toggleToolbar)
    window.addEventListener("vessel-browser-toggle-fullscreen", toggleFullscreen)
    window.addEventListener("vessel-browser-open-quick-controls", openQuickControls)
    window.addEventListener("vessel-browser-open-find", openFind)
    window.addEventListener("vessel-browser-find", pageFind)
    const stopDevtools = window.electronAPI.onBrowserToggleDevtools?.((id) => {
      if (withGuest(views.current.get(tab.id), (guest) => guest.getWebContentsId()) === id) setDevtoolsOpen((open) => !open)
    })
    const unsubscribe = window.electronAPI.onBrowserFind((id) => {
      if (withGuest(views.current.get(tab.id), (guest) => guest.getWebContentsId()) === id) show()
    })
    return () => {
      window.removeEventListener("keydown", keydown, true)
      window.removeEventListener("vessel-browser-refresh", refreshCurrentTab)
      window.removeEventListener("vessel-browser-toggle-toolbar", toggleToolbar)
      window.removeEventListener("vessel-browser-toggle-fullscreen", toggleFullscreen)
      window.removeEventListener("vessel-browser-open-quick-controls", openQuickControls)
      window.removeEventListener("vessel-browser-open-find", openFind)
      window.removeEventListener("vessel-browser-find", pageFind)
      stopDevtools?.()
      stopFullscreen?.()
      unsubscribe()
    }
  }, [visible, tab.id, ownsShortcuts, focusedActivity])

  /** Refreshes the current state. */
  const update = useCallback(
    (id: string, patch: Partial<Tab>) =>
      setAllTabs((current) => {
        const index = current.findIndex((item) => item.id === id)
        if (index < 0 || (Object.keys(patch) as (keyof Tab)[]).every((key) => current[index][key] === patch[key])) return current
        const next = [...current]
        const updated = { ...current[index], ...patch }
        next[index] = updated.url ? updated : { ...updated, favicon: undefined }
        return next
      }),
    []
  )
  const pendingInspect = useRef<{ x: number; y: number; property?: string; targetKey?: string } | undefined>(undefined)
  const [inspectRevision, setInspectRevision] = useState(0)
  const inspectPage = (point: { x: number; y: number; property?: string; targetKey?: string }) => {
    pendingInspect.current = point
    setDevtoolsOpen(true)
    setInspectRevision((revision) => revision + 1)
  }
  useEffect(() => {
    const inspect = (event: Event) => {
      const request = (event as CustomEvent<{ id: number; property: string; targetKey: string }>).detail
      if (!visible || withGuest(views.current.get(tab.id), guest => guest.getWebContentsId()) !== request.id) return
      inspectPage({ x: 0, y: 0, property: request.property, targetKey: request.targetKey })
    }
    window.addEventListener("vessel-browser-inspect-style", inspect)
    return () => window.removeEventListener("vessel-browser-inspect-style", inspect)
  }, [visible, tab.id])
  const devtoolsCloseTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const devtoolsAttached = useRef(false)
  const dockedMotion = moving && dock !== "detached"
  useEffect(() => {
    const element = devtoolsHost.current
    const view = views.current.get(tab.id)
    clearTimeout(devtoolsCloseTimer.current)
    const closing = !devtoolsOpen && devtoolsAttached.current && dock !== "detached" && visible
    if ((!devtoolsOpen && !closing) || !element || !view) {
      devtoolsAttached.current = false
      void window.electronAPI.setBrowserDevtools(null).catch(() => {})
      return
    }
    let disposed = false

    const viewport = () => {
      const rect = element.getBoundingClientRect()
      return dock === "detached" || dockedMotion ? rect : browserDevtoolsViewport(rect)
    }
    const hasPopup = () => browserPopupOverlapsPane(viewport())
    let popupOpen = hasPopup()
    /** Synchronizes sync. */
    const sync = () => {
      if (disposed) return
      popupOpen = hasPopup()
      const { left: x, top: y, width, height } = viewport()
      const control = document.querySelector<HTMLElement>('[data-vessel-control="true"]')
      const button = control?.querySelector("button")
      const rect = button?.getBoundingClientRect()
      const style = button && getComputedStyle(button)
      const controlOverlay = control && !control.hidden && rect && style && dock !== "detached" ? {
        x: rect.x - x, y: rect.y - y, width: rect.width, height: rect.height,
        icon: button.querySelector("svg")?.outerHTML || "", color: style.color,
        background: style.backgroundColor, border: style.borderColor, shadow: style.boxShadow
      } : undefined
      try {
        const inspect = pendingInspect.current
        pendingInspect.current = undefined
        devtoolsAttached.current = true
        // A native WebContentsView cannot inherit CSS transforms. Keep its last
        // geometry while the preview inside BrowserDevtoolsPane moves with the
        // browser, then remeasure after removing the layer transform. Detached
        // console windows never participate in this handoff.
        void window.electronAPI.setBrowserDevtools(view.getWebContentsId(), { x, y, width, height }, { font: consoleFont, size: consoleSize, language: consoleLanguage, detached: dock === "detached", hidden: !visible || dockedMotion || (dock !== "detached" && (popupOpen || width < 1 || height < 1)), occluded: !dockedMotion && visible && dock !== "detached" && popupOpen, pageTitle: tab.title, pageURL: input ?? tab.url, inspect, control: controlOverlay }).catch((error) => {
          if (!disposed) {
            update(tab.id, { error: String(error) })
            setDevtoolsOpen(false)
          }
        })
      } catch {
        /* guest 尚未完成挂载，dom-ready 后重试。 */
      }
    }
    // Native WebContentsViews sit above DOM portals, irrespective of CSS z-index.
    let syncFrame = 0
    const stopWatchingPopups = watchBrowserPopupOverlap(viewport, (next) => {
      popupOpen = next
      sync()
    }, !dockedMotion && dock !== "detached")
    const popupObserver = new MutationObserver((mutations) => {
      const controlChanged = mutations.some(({ target }) => target instanceof Element && target.closest('[data-vessel-control="true"]'))
      if (!controlChanged) return
      cancelAnimationFrame(syncFrame)
      syncFrame = requestAnimationFrame(sync)
    })
    popupObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state", "data-visible", "data-removed", "data-mounted", "class", "style", "hidden"] })
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    view.addEventListener("dom-ready", sync)
    window.addEventListener("resize", sync)
    sync()
    if (closing) {
      // Keep the real console attached while ResizeObserver follows the closing panel.
      devtoolsCloseTimer.current = setTimeout(() => {
        disposed = true
        devtoolsAttached.current = false
        void window.electronAPI.setBrowserDevtools(null).catch(() => {})
      }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260)
    }
    return () => {
      disposed = true
      observer.disconnect()
      popupObserver.disconnect()
      stopWatchingPopups()
      cancelAnimationFrame(syncFrame)
      view.removeEventListener("dom-ready", sync)
      window.removeEventListener("resize", sync)
      clearTimeout(devtoolsCloseTimer.current)
      // Defer closing so a dock/font change reuses the open DevTools instead of tearing it down and reopening (which left it blank).
      devtoolsCloseTimer.current = setTimeout(() => void window.electronAPI.setBrowserDevtools(null).catch(() => {}), 80)
    }
  }, [visible, dockedMotion, devtoolsOpen, tab.id, tab.url, tab.ready, tab.title, input, dock, consoleFont, consoleSize, consoleLanguage, inspectRevision])

  /** Performs the navigate operation. */
  const navigate = (value: string) => {
    try {
      const url = browserURL(value)
      if (!url) return
      const view = views.current.get(tab.id)
      update(tab.id, { url, loading: true, error: "", picker: undefined })
      setInput(null)
      if (view) void view.loadURL(url).catch((error) => {
        const message = browserNavigationError(error)
        if (message) update(tab.id, { error: message, loading: false })
      })
    } catch (error) {
      update(tab.id, { error: String(error) })
    }
  }

  /** Adds add. */
  const add = () => {
    const item = newTab()
    setTabs((current) => [...current, item])
    setActive(item.id)
    setInput(null)
  }
  useEffect(
    () =>
      window.electronAPI.onBrowserNewTab((url, opener) => {
        if (!/^(https?|chrome-extension|file):\/\//i.test(url)) return
        const item = { ...newTab(), url, loading: true, openerId: [...views.current.entries()].find(([, view]) => withGuest(view, (guest) => guest.getWebContentsId()) === opener)?.[0] }
        setTabs((current) => {
          const openerIndex = current.findIndex((tab) => tab.id === item.openerId)
          if (openerIndex === -1) return [...current, item]
          const insertAt = openerIndex + 1
          return [...current.slice(0, insertAt), item, ...current.slice(insertAt)]
        }, item.openerId)
        setActive(item.id)
        setInput(null)
      }),
    []
  )

  /** Remove a group in one state update so successive single-tab closes cannot restore members. */
  const closeTabs = (ids: string[]) => {
    const removed = new Set(ids)
    if (!tabs.some((item) => removed.has(item.id))) return
    const remaining = tabs.filter((item) => !removed.has(item.id))
    if (!remaining.length) remaining.push(newTab())
    setTabs(remaining)
    if (removed.has(tab.id)) {
      const previous = tabs.slice(0, tabs.findIndex((item) => item.id === tab.id)).filter((item) => !removed.has(item.id)).at(-1)
      setActive(remaining.find((item) => item.id === tab.openerId)?.id || previous?.id || remaining[0].id)
      setInput(null)
    }
  }
  const close = (id: string) => closeTabs([id])

  /** Adds tab right of. */
  const addTabRightOf = (targetId: string, duplicate = false) => {
    const source = duplicate ? tabs.find((item) => item.id === targetId) : undefined
    if (duplicate && !source) return
    const item: Tab = source
      ? { ...newTab(), url: source.url, title: source.title, favicon: source.favicon, zoom: source.zoom, loading: !!source.url, openerId: source.id }
      : newTab()
    setTabs((current) => {
      const index = current.findIndex((t) => t.id === targetId)
      if (index < 0) return [...current, item]
      const next = [...current]
      next.splice(index + 1, 0, item)
      return next
    })
    setActive(item.id)
    setInput(null)
  }

  /** Chrome-style split view: the tab keeps the left pane and a "choose a tab" picker opens on the right. */
  const splitTab = (targetId: string) => {
    if (!tabs.some((item) => item.id === targetId)) return
    const picker: Tab = { ...newTab(), title: "选择标签页", picker: true }
    setTabs((current) => {
      const index = current.findIndex((t) => t.id === targetId)
      if (index < 0) return [...current, picker]
      const next = [...current]
      next.splice(index + 1, 0, picker)
      return next
    })
    setSplit({ left: targetId, right: picker.id })
    setActive(targetId)
    setActive(picker.id)
    setInput(null)
  }

  /** Replaces the picker with an existing tab (moved beside the left one) or with a fresh blank tab. */
  const pickSplitTab = (chosenId?: string) => {
    if (!splitPair) return
    const { left, right } = splitPair
    const chosen = chosenId ? tabs.find((item) => item.id === chosenId) : newTab()
    if (!chosen) return
    setTabs((current) => {
      const next = current.filter((item) => item.id !== right && item.id !== chosen.id)
      next.splice(next.findIndex((item) => item.id === left) + 1, 0, chosen)
      return next
    })
    setSplit({ left, right: chosen.id })
    setActive(chosen.id)
    setInput(null)
  }

  /** Ends the split view; an unfilled picker tab is discarded, real tabs stay open. */
  const closeSplit = () => {
    const pair = splitPair
    setSplit(null)
    if (!pair) return
    const picker = tabs.find((item) => item.picker && (item.id === pair.left || item.id === pair.right))
    if (!picker) return
    setTabs((current) => current.filter((item) => item.id !== picker.id))
    if (tab.id === picker.id) setActive(pair.left)
  }

  /** Toggles pin tab. */
  const togglePinTab = (id: string | string[]) => {
    const ids = new Set(Array.isArray(id) ? id : [id])
    setTabs((current) => {
      const pinned = !current.filter((item) => ids.has(item.id)).every((item) => item.pinned)
      return current.map((item) => ids.has(item.id) ? { ...item, pinned } : item)
    })
  }

  /** Closes other tabs. */
  const closeOtherTabs = (id: string | string[]) => {
    const ids = Array.isArray(id) ? id : [id]
    if (!ids.length) return
    setTabs((current) => current.filter((item) => ids.includes(item.id) || item.pinned))
    setActive(ids[0])
    setInput(null)
  }

  /** Closes right tabs. */
  const closeRightTabs = (id: string) => {
    const index = tabs.findIndex((item) => item.id === id)
    if (index < 0) return
    const remaining = tabs.filter((item, position) => position <= index || item.pinned)
    setTabs(remaining)
    if (!remaining.some((item) => item.id === tab.id)) {
      setActive(id)
      setInput(null)
    }
  }

  const [dragTabId, setDragTabId] = useState<string | null>(null)

  /** Performs the reorder tabs operation. */
  const reorderTabs = (sourceId: string, targetId: string) => {
    setTabs((current) => {
      const sourceIndex = current.findIndex((item) => item.id === sourceId)
      const targetIndex = current.findIndex((item) => item.id === targetId)
      if (sourceIndex < 0 || targetIndex < 0) return current
      const next = [...current]
      const [moved] = next.splice(sourceIndex, 1)
      next.splice(targetIndex, 0, moved)
      return next
    })
  }
  useEffect(() => {
    /** Performs the action operation. */
    const action = (event: Event) => {
      const detail = (event as CustomEvent<{ action: string; id: string; url?: string }>).detail
      if (detail.action === "new" && detail.url) {
        const item = { ...newTab(), url: detail.url, loading: true }
        setTabs((current) => {
          const index = current.findIndex((entry) => entry.id === tab.id)
          const position = index < 0 ? current.length : index + 1
          return [...current.slice(0, position), item, ...current.slice(position)]
        })
        setActive(item.id)
        setInput(null)
      } else if (detail.action === "new") add()
      else if (detail.action === "close") close(detail.id)
    }
    window.addEventListener("vessel-browser-tab-action", action)
    return () => window.removeEventListener("vessel-browser-tab-action", action)
  })

  /** Performs the zoom operation. */
  const zoom = (delta: number) => {
    const value = Math.max(0.5, Math.min(2, tab.zoom + delta))
    withGuest(views.current.get(tab.id), (guest) => guest.setZoomFactor(value))
    update(tab.id, { zoom: value })
  }

  /** Performs the bookmark operation. */
  const bookmark = () => {
    if (!tab.url || state.bookmarksReady === false) return
    const favicon = state.incognito ? undefined : tab.favicon
    setBookmarks(current => current.some(item => item.url === tab.url) ? current.filter(item => item.url !== tab.url) : [...current, { url: tab.url, title: tab.title, favicon }])
  }

  return { quickControlsEnabled, quickControlsOpen, setQuickControlsOpen, addressResetVersion, inspectPage, searchPage, update, navigate, add, close, closeTabs, addTabRightOf, splitTab, pickSplitTab, closeSplit, reloadTab, togglePinTab, closeOtherTabs, closeRightTabs, dragTabId, setDragTabId, reorderTabs, zoom, bookmark }
}
