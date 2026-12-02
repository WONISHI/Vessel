import { DEFAULT_SITE_COLOR, faviconColor } from "@/pages/browser/favicon-color"
import { useBrowserErrorAlerts } from "@/pages/browser/use-browser-error-alerts"
import { browserNavigationError } from "@/pages/browser/navigation-error"
import { guestAppearanceScript } from "@/pages/browser/guest-appearance"
import { useDarkAppearance } from "@/hooks/use-dark-appearance"
import { Tab } from "@/pages/browser/components/index-shared"
import { markGuestReady, withGuest } from "@/pages/browser/guest-lifecycle"
import { pageObserverScript } from "@/pages/browser/page-observer"
import { createPageAccentScript } from "@/pages/browser/page-accent"
import { conventionalSiteIcons, isSiteIcon } from "@/pages/browser/site-icon-candidates"
import { webviewAttributes } from "@/pages/browser/webview-attributes"
import type { WebviewTag } from "electron"
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

// Reuse successful icon samples across tabs in the same browser partition.
const siteIconColors = new Map<string, string>()

/** Renders the guest component. */
export const Guest = memo(function Guest({ tab, partition, visible, register, update, onFocus, paneActive, splitSide }: { splitSide?: "left" | "right"; paneActive?: boolean; partition?: string; tab: Tab; visible: boolean; register: (id: string, view: WebviewTag | null) => void; update: (id: string, patch: Partial<Tab>) => void; onFocus?: (id: string) => void }) {
  const dark = useDarkAppearance()
  const ref = useRef<WebviewTag | null>(null)
  const [documentReady, setDocumentReady] = useState(0)
  const [iconRevision, setIconRevision] = useState(0)
  const [loadedFavicon, setLoadedFavicon] = useState<string>()
  const reportedFavicon = useRef<{ url: string; source: string; revision?: number } | null>(null)
  const updateRef = useRef(update)
  useLayoutEffect(() => { updateRef.current = update }, [update])
  const focusRef = useRef(onFocus)
  useLayoutEffect(() => { focusRef.current = onFocus }, [onFocus])
  useBrowserErrorAlerts(ref, tab.id, updateRef)
  useEffect(() => {
    const view = ref.current
    if (!view) return
    const focus = () => focusRef.current?.(tab.id)
    view.addEventListener("focus", focus)
    return () => view.removeEventListener("focus", focus)
  }, [tab.id])
  useEffect(() => {
    const loaded = (event: Event) => {
      const source = (event as CustomEvent<string>).detail
      if (isSiteIcon(source) && (source === tab.favicon || source === tab.faviconBrand || tab.faviconCandidates?.includes(source) || conventionalSiteIcons(tab.url).includes(source))) {
        setLoadedFavicon(source)
        setIconRevision(value => value + 1)
        if (source !== tab.favicon) updateRef.current(tab.id, { favicon: source })
      }
    }
    window.addEventListener("vessel-favicon-loaded", loaded)
    return () => window.removeEventListener("vessel-favicon-loaded", loaded)
  }, [tab.id, tab.favicon, tab.faviconCandidates, tab.faviconBrand, tab.url])
  useEffect(() => {
    if (!documentReady || !loadedFavicon || (partition && partition !== webviewAttributes.partition) || !/^https?:\/\//i.test(tab.url)) return
    const previous = reportedFavicon.current
    if (previous?.url === tab.url && previous.source === loadedFavicon && previous.revision === tab.faviconRevision) return
    const request = withGuest(ref.current, guest => window.electronAPI?.recordBrowserFavicon?.(guest.getWebContentsId(), tab.url, loadedFavicon))
    if (!request) return
    const report = { url: tab.url, source: loadedFavicon, revision: tab.faviconRevision }
    reportedFavicon.current = report
    void request.catch(() => { if (reportedFavicon.current === report) reportedFavicon.current = null })
  }, [documentReady, iconRevision, loadedFavicon, partition, tab.faviconRevision, tab.url])
  useEffect(() => {
    if (!documentReady) return
    const view = ref.current
    if (!view) return
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    const apply = (color: string) => {
      if (cancelled) return
      updateRef.current(tab.id, { faviconColor: color })
      withGuest(view, guest => guest.send("vessel:site-color", color))
    }
    let fallback: string | undefined
    try {
      const page = new URL(tab.url)
      if (/^https?:$/.test(page.protocol)) fallback = new URL("/favicon.ico", page).href
    } catch { /* Blank/local pages retain the default green. */ }
    // Sample the icon that actually painted when a preferred source failed.
    const knownIcons = [tab.favicon, ...(tab.faviconCandidates ?? []), ...conventionalSiteIcons(tab.url), tab.faviconBrand]
    const source = loadedFavicon && knownIcons.includes(loadedFavicon) ? loadedFavicon : tab.favicon || tab.faviconCandidates?.[0] || fallback
    let origin = tab.url
    try { origin = new URL(tab.url).origin } catch { /* Blank/local page. */ }
    const key = `${partition || webviewAttributes.partition}\n${origin}\n${source || ""}\n${dark}`
    const cachedColor = siteIconColors.get(key)
    apply(cachedColor ?? DEFAULT_SITE_COLOR)
    if (source && !cachedColor) {
      // Alternate between the announced icon and /favicon.ico across retries, and keep retrying with backoff.
      const candidates = [...new Set([source, fallback].filter((value): value is string => !!value))]
      const delays = [150, 500, 1500, 4000, 8000]
      const canReadIcon = typeof window.electronAPI?.browserFaviconData === "function"
      const sample = async (attempt: number) => {
        if (cancelled) return
        const id = withGuest(view, guest => guest.getWebContentsId())
        let data: string | undefined
        const candidate = candidates[attempt % candidates.length]
        if (/^data:image\//i.test(candidate)) {
          data = candidate
        } else if (id !== undefined && canReadIcon) {
          data = await window.electronAPI.browserFaviconData(id, candidate, ...(attempt > 0 ? [{ fresh: true }] as const : [])).catch(() => undefined)
        }
        const icon = await faviconColor(data, dark)
        if (cancelled) return
        if (icon) {
          siteIconColors.set(key, icon.color)
          if (siteIconColors.size > 128) siteIconColors.delete(siteIconColors.keys().next().value!)
          apply(icon.color)
        } else {
          const value: unknown = await withGuest(view, guest => guest.executeJavaScript(createPageAccentScript(dark)))?.catch(() => undefined)
          if (cancelled) return
          if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) { apply(value); return }
          // Retry while the displayed icon or page branding might still be loading.
          if (canReadIcon && (!data || attempt < 2) && attempt < delays.length) retryTimer = setTimeout(() => void sample(attempt + 1), delays[attempt])
        }
      }
      void sample(0)
    }
    return () => { cancelled = true; clearTimeout(retryTimer) }
  }, [documentReady, iconRevision, loadedFavicon, tab.id, tab.url, tab.favicon, tab.faviconCandidates, tab.faviconBrand, partition, dark])
  const zoomRef = useRef(tab.zoom ?? 1)
  const visibleRef = useRef(visible)
  const syncZoom = useCallback(() => {
    if (!visibleRef.current) return
    withGuest(ref.current, guest => {
      const expected = zoomRef.current
      if (Math.abs(guest.getZoomFactor() - expected) > 0.001) guest.setZoomFactor(expected)
    })
  }, [])
  useLayoutEffect(() => {
    zoomRef.current = tab.zoom ?? 1
    visibleRef.current = visible
    syncZoom()
  }, [tab.zoom, visible, syncZoom])
  useEffect(() => {
    const resume = () => { if (!document.hidden) syncZoom() }
    window.addEventListener("focus", resume)
    document.addEventListener("visibilitychange", resume)
    return () => {
      window.removeEventListener("focus", resume)
      document.removeEventListener("visibilitychange", resume)
    }
  }, [syncZoom])
  const appliedTheme = useRef<{ document: number; dark: boolean; runtime: boolean } | undefined>(undefined)
  // Theme each document once; returning to a tab must not reinstall DarkReader.
  useEffect(() => {
    if (!visible || !documentReady) return
    const previous = appliedTheme.current
    if (previous?.document === documentReady && previous.dark === dark) return
    const runtime = previous?.document === documentReady && previous.runtime
    const next = { document: documentReady, dark, runtime: Boolean(runtime || dark) }
    appliedTheme.current = next
    withGuest(ref.current, view => void view.executeJavaScript(guestAppearanceScript(dark, true, !runtime)).catch(error => {
      if (appliedTheme.current === next) appliedTheme.current = undefined
      console.warn("网页主题切换失败", error)
    }))
  }, [dark, visible, documentReady])
  const [initialURL] = useState(tab.url || "about:blank")
  const [initialAttributes] = useState(() => ({ ...webviewAttributes, partition: partition || webviewAttributes.partition, webpreferences: `zoomFactor=${tab.zoom}` }))
  useEffect(() => {
    const view = ref.current
    if (!view) return

    let navigationURL = tab.url
    let iconRevision = tab.faviconRevision ?? 0
    let nativeIcons: string[] = [], pageIcons: string[] = []
    let pageBrand: string | undefined
    const publishIcons = () => updateRef.current(tab.id, { faviconCandidates: [...new Set([...pageIcons, ...nativeIcons])].slice(0, 12), faviconBrand: pageBrand })
    /** Synchronizes sync. */
    const sync = () => withGuest(view, (guest) => {
      navigationURL = guest.getURL()
      const home = navigationURL === "about:blank"
      updateRef.current(tab.id, { url: home ? "" : navigationURL, title: home ? "新标签页" : guest.getTitle() || "正在加载…", back: guest.canGoBack(), forward: guest.canGoForward(), ...(home ? { loading: false, error: "", favicon: undefined, faviconCandidates: undefined, faviconBrand: undefined, faviconColor: undefined, devError: undefined, videoPlaying: false, mediaPlaying: false } : {}) })
    })

    let mediaRevision = 0
    const syncVideoPlaying = () => {
      const revision = ++mediaRevision
      void withGuest(view, (guest) => guest.executeJavaScript(`(() => {
        const floating = document.getElementById("vessel-floating-video")?.shadowRoot?.querySelector("video")
        const playing = (video) => !video.paused && !video.ended
        const videoPlaying = Boolean(floating && playing(floating)) || Array.from(document.querySelectorAll("video")).some(playing)
        return { videoPlaying, mediaPlaying: videoPlaying || Array.from(document.querySelectorAll("audio")).some(playing) }
      })()`).then((playing) => {
        if (revision === mediaRevision) updateRef.current(tab.id, { videoPlaying: playing?.videoPlaying === true, mediaPlaying: playing?.mediaPlaying === true })
      }).catch(() => {}))
    }

    // Navigation can restore Chromium's host zoom; always use the latest tab value,
    // including 100%, both at DOM readiness and after the navigation finishes.
    const applyZoom = syncZoom

    /** Handles ready events. */
    const onReady = () => {
      void view.executeJavaScript(pageObserverScript).catch((error) => console.warn("页面监听注入失败", error))
      markGuestReady(view, true)
      syncVideoPlaying()
      setDocumentReady((revision) => revision + 1)
      syncZoom()
      sync()
      updateRef.current(tab.id, { ready: true })
    }

    /** Starts start. */
    const start = (event: Electron.DidStartNavigationEvent) => {
      if (event.isMainFrame && !event.isInPlace) {
        mediaRevision++
        appliedTheme.current = undefined
        setDocumentReady(0)
        setLoadedFavicon(undefined)
        let sameSite = false
        try {
          const previous = new URL(navigationURL), next = new URL(event.url)
          sameSite = previous.origin !== "null" ? previous.origin === next.origin : previous.href === next.href
        } catch { /* Unknown destinations reset the previous site's accent. */ }
        navigationURL = event.url
        nativeIcons = []
        pageIcons = []
        pageBrand = undefined
        // Reloading must not flash the green fallback while the button shows Stop.
        updateRef.current(tab.id, { loading: true, error: "", faviconCandidates: undefined, faviconBrand: undefined, faviconRevision: ++iconRevision, ...(!sameSite ? { favicon: undefined, faviconColor: undefined } : {}), devError: undefined, videoPlaying: false, mediaPlaying: false })
      }
    }

    const loading = () => updateRef.current(tab.id, { loading: true, error: "" })

    /** Stops stop. */
    const stop = () => {
      syncZoom()
      sync()
      updateRef.current(tab.id, { loading: false })
    }

    /** Performs the favicon operation. */
    const favicon = (event: Electron.PageFaviconUpdatedEvent) => {
      nativeIcons = event.favicons.filter(isSiteIcon).slice(0, 8)
      publishIcons()
    }

    /** Performs the fail operation. */
    const fail = (event: Electron.DidFailLoadEvent) => {
      if (event.isMainFrame && event.errorCode !== -3) updateRef.current(tab.id, { loading: false, error: browserNavigationError(event.errorDescription) })
    }

    /** Performs the message operation. */
    const message = (event: Electron.IpcMessageEvent) => {
      if (event.channel === "vessel-focus" || event.channel === "vessel-search-handled") {
        const value = event.args[0]
        if (typeof value === "boolean") view.dataset[event.channel === "vessel-focus" ? "inputFocused" : "pageHandlesSearch"] = String(value)
      }
      if (event.channel === "vessel-favicon") {
        const payload = event.args[0] as { icons?: unknown; brand?: unknown } | undefined
        if (Array.isArray(payload?.icons)) {
          pageIcons = payload.icons.filter(isSiteIcon).slice(0, 8)
          pageBrand = isSiteIcon(payload.brand) ? payload.brand : undefined
          publishIcons()
        }
      }
      if (event.channel === "vessel-context-menu") {
        const point = event.args[0]
        if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
          const rect = view.getBoundingClientRect()
          const scale = rect.width / (view.offsetWidth || rect.width || 1)
          window.dispatchEvent(new CustomEvent("vessel-browser-context-menu", { detail: { tabId: tab.id, guestId: view.getWebContentsId(), imageDocument: point.imageDocument === true, x: point.x, y: point.y, left: rect.left + point.x * view.getZoomFactor() * scale, top: rect.top + point.y * view.getZoomFactor() * scale } }))
        }
      }
      if (event.channel === "vessel-inspect-style") {
        const request = event.args[0]
        if (typeof request?.property === "string" && /^[-a-zA-Z0-9_]{1,160}$/.test(request.property) && typeof request.targetKey === "string" && /^__vesselStyleTarget_[a-z0-9]{1,30}$/.test(request.targetKey)) {
          window.dispatchEvent(new CustomEvent("vessel-browser-inspect-style", { detail: { id: view.getWebContentsId(), ...request } }))
        }
      }
      if (event.channel === "vessel-zoom-changed") {
        const zoom = event.args[0]
        if (typeof zoom === "number" && Number.isFinite(zoom) && zoom >= 0.5 && zoom <= 2) {
          zoomRef.current = zoom
          updateRef.current(tab.id, { zoom })
        }
      }
      if (event.channel === "vessel-navigation") sync()
      if (event.channel === "vessel-open-top-search") window.dispatchEvent(new CustomEvent("vessel-browser-open-top-search", { detail: tab.id }))
      if (event.channel === "vessel-find") window.dispatchEvent(new CustomEvent("vessel-browser-find", { detail: view.getWebContentsId() }))
    }
    view.addEventListener("focus", syncZoom)
    view.addEventListener("media-started-playing", syncVideoPlaying)
    view.addEventListener("media-paused", syncVideoPlaying)
    view.addEventListener("ipc-message", message)
    view.addEventListener("page-favicon-updated", favicon)
    view.addEventListener("dom-ready", onReady)
    view.addEventListener("did-finish-load", applyZoom)
    view.addEventListener("did-navigate", sync)
    view.addEventListener("did-navigate-in-page", sync)
    view.addEventListener("page-title-updated", sync)
    view.addEventListener("did-start-navigation", start)
    view.addEventListener("did-start-loading", loading)
    view.addEventListener("did-stop-loading", stop)
    view.addEventListener("did-fail-load", fail)
    return () => {
      mediaRevision++
      view.removeEventListener("focus", syncZoom)
      view.removeEventListener("media-started-playing", syncVideoPlaying)
      view.removeEventListener("media-paused", syncVideoPlaying)
      view.removeEventListener("ipc-message", message)
      markGuestReady(view, false)
      view.removeEventListener("page-favicon-updated", favicon)
      view.removeEventListener("dom-ready", onReady)
      view.removeEventListener("did-finish-load", applyZoom)
      view.removeEventListener("did-navigate", sync)
      view.removeEventListener("did-navigate-in-page", sync)
      view.removeEventListener("page-title-updated", sync)
      view.removeEventListener("did-start-navigation", start)
      view.removeEventListener("did-start-loading", loading)
      view.removeEventListener("did-stop-loading", stop)
      view.removeEventListener("did-fail-load", fail)
    }
  }, [tab.id, syncZoom])
  return (
    <webview
      ref={useCallback(
        (view: WebviewTag | null) => {
          ref.current = view
          register(tab.id, view)
        },
        [register, tab.id]
      )}
      src={initialURL}
      data-pane-active={paneActive ? "" : undefined}
      data-split-side={splitSide}
      {...initialAttributes}
      style={{ flex: "1 1 0", minWidth: 0, height: "100%", display: visible ? "flex" : "none" }}
    />
  )
})
