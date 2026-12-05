import { Suspense, useEffect, useState } from "react"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { useTransit } from "@/components/transit/state"
import { createMemoryHistory, createRouter } from "@vessel/react-router"
import { RouterProvider } from "@vessel/react-router/components"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import { TopSearch } from "@/components/layout/top-search"
import { BrowserPage } from "./components/browser-page"
import { BrowserSaveNotifications } from "./components/browser-save-notifications"
import { useBrowserTabs } from "./tab-state"
import { applyAppearance } from "@/pages/settings/appearance"
import { setSearchEngine } from "./url"
import { setBrowserDefaultZoom } from "./default-zoom"
import "./index.css"

const TransitPanel = lazyWithRetry(() => import("@/components/transit/panel").then(module => ({ default: module.TransitPanel })))

function StandalonePage() {
  const tabs = useBrowserTabs()
  const { selected } = useTransit()
  const [transitMounted, setTransitMounted] = useState(false)
  // Load preview code on first use, then retain the panel for closing/docking transitions.
  if (selected && !transitMounted) setTransitMounted(true)
  useEffect(() => { document.title = tabs.find(tab => tab.active)?.title || "浏览器" }, [tabs])
  useEffect(() => {
    void window.electronAPI.browserStandaloneReady().catch(console.error)
    const apply = () => { void window.electronAPI.getSettings().then(settings => {
      applyAppearance(settings); setSearchEngine(settings.searchEngine || "bing"); setBrowserDefaultZoom(settings.browserDefaultZoom)
    }).catch(console.error) }
    apply()
    window.addEventListener("vessel:settings-saved", apply)
    const media = matchMedia("(prefers-color-scheme: dark)")
    media.addEventListener("change", apply)
    return () => { window.removeEventListener("vessel:settings-saved", apply); media.removeEventListener("change", apply) }
  }, [])
  return <TooltipProvider><TopSearch standaloneBrowser /><BrowserPage standalone />{transitMounted && <Suspense fallback={null}><TransitPanel standalone /></Suspense>}<BrowserSaveNotifications /><Toaster /></TooltipProvider>
}

export default function StandaloneBrowser() {
  const [router] = useState(() => createRouter({ history: createMemoryHistory(["/browser"]), routes: [{ path: "/browser", component: StandalonePage }] }))
  return <RouterProvider router={router} />
}
