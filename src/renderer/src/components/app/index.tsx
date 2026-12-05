import { setBrowserDefaultZoom } from "@/pages/browser/default-zoom"
import { consumeDatabaseSyncSuccess, reloadDataDomainRenderer } from "@/lib/data-domain-renderer"
import { NativeFileMenu } from "@/components/native-file-menu"
import { hasSavedStartupRoute } from "@/router/route-persistence"
import { TopSearch } from "@/components/layout/top-search"
import type { WorkspaceData } from "@vessel/type"
import { CommandPalette } from "@/components/command-palette"
import { TransitPanel } from "@/components/transit/panel"
import { useDismissTransitOnNavigation } from "@/components/transit/route-dismiss"
import { addTransitFile } from "@/components/transit/state"
import { Toaster, toast } from "@/components/ui/sonner"
import { BrowserKeepAlive } from "@/pages/browser/components/keep-alive"
import { BrowserSaveNotifications } from "@/pages/browser/components/browser-save-notifications"
import { setSearchEngine } from "@/pages/browser/url"
import { OfficeKeepAlive } from "@/pages/office/index"
import { selectResourceProject } from "@/pages/resources/current-project"
import { applyAppearance } from "@/pages/settings/appearance"
import { useRouter } from "@vessel/react-router"
import { useEffect } from "react"
import { useLocation } from "react-router-dom"

import DevTool from "@/components/core/devtool/index"
import { WorkspaceRouteCache } from "@/components/workspace-route-cache/index"
import { pageTransitionKey, rememberPageContent } from "@/lib/page-transition"
import { ActivityDockLayout } from "@/features/activity-dock/layout"
import { GitAuthDialog } from "@/pages/git/components/git-auth-dialog"
import { persistGitRepoPath } from "@/pages/git/utils"
import { updateGitViewState } from "@/pages/git/view-state"

/** Renders the app component. */
function App() {
  const router = useRouter()
  useEffect(() => {
    const openFile = (event: Event) => {
      const { root, path } = (event as CustomEvent<{ root: string; path: string }>).detail
      void (async () => {
        const project = { name: root.split(/[\\/]/).filter(Boolean).pop() || root, path: root }
        const projects = (await window.electronAPI.getAppState<Array<typeof project>>("project-library")) ?? []
        if (!projects.some(item => item.path === root)) await window.electronAPI.setAppState("project-library", [...projects, project])
        selectResourceProject(project, path)
        window.dispatchEvent(new Event("vessel:resource-changed"))
        await router.push("/resources")
      })().catch(error => toast.error(String(error)))
    }
    const openScm = (event: Event) => {
      const { root } = (event as CustomEvent<{ root: string }>).detail
      persistGitRepoPath(root); updateGitViewState(root, { activeTab: "status" })
      window.dispatchEvent(new CustomEvent("vessel:git-repository-selected", { detail: root }))
      void router.push("/git")
    }
    window.addEventListener("vessel:open-git-file", openFile)
    window.addEventListener("vessel:open-git-scm", openScm)
    return () => { window.removeEventListener("vessel:open-git-file", openFile); window.removeEventListener("vessel:open-git-scm", openScm) }
  }, [router])
  useEffect(() => { if (consumeDatabaseSyncSuccess()) toast.success('同步成功') }, [])
  useEffect(() => window.electronAPI.databaseSync?.onSourceChanged?.(reloadDataDomainRenderer), [])
  useEffect(() => window.electronAPI.onOpenSettings?.(() => void router.push("/settings")), [router])
  const location = useLocation()
  useDismissTransitOnNavigation()
  const loginEntry = location.pathname.startsWith("/login")
  useEffect(() => rememberPageContent(pageTransitionKey(location.pathname)), [location.pathname])
  useEffect(() => {
    const route = router.resolve(location.pathname + location.search + location.hash)
    document.title = typeof route.meta.title === "string" ? route.meta.title : "Vessel"
  }, [router, location.pathname, location.search, location.hash])
  useEffect(() => {
    let notifiedVersion: string | undefined
    const notify = (state: Awaited<ReturnType<Window["electronAPI"]["getAppUpdate"]>>) => {
      if (state.status !== "available" || notifiedVersion === state.version) return
      notifiedVersion = state.version
      toast.info(`Vessel ${state.version} 可更新`, {
        id: "vessel-app-update",
        action: { label: "查看更新", onClick: () => void router.push("/settings") }
      })
    }
    const unsubscribe = window.electronAPI.onAppUpdate(notify)
    let active = true
    void window.electronAPI.getAppUpdate().then((state) => { if (active) notify(state) }).catch(console.error)
    return () => { active = false; unsubscribe() }
  }, [router])
  useEffect(() => {
    /** Refreshes the current state. */
    const update = () => {
      let root: string | null = null
      try {
        root = JSON.parse(localStorage.getItem("app_current_workspace") || "null")?.path || null
      } catch { /* Invalid cached workspace state is treated as no workspace. */ }
      const from = sessionStorage.getItem("vessel-settings-from") || ""
      if (location.pathname.startsWith("/resources") || (location.pathname === "/settings" && from.startsWith("/resources"))) {
        root = null
      }
      void window.electronAPI
        .setBackupWorkspace(root)
        .then(() => window.dispatchEvent(new Event("vessel:sync-context")))
        .catch(console.error)
    }
    update()
    window.addEventListener("vessel:workspace-changed", update)
    return () => window.removeEventListener("vessel:workspace-changed", update)
  }, [location.pathname])
  useEffect(() => {
    /** Applies apply. */
    const apply = () => {
      void window.electronAPI
        .getSettings()
        .then((settings) => {
          applyAppearance(settings)
          setSearchEngine(settings.searchEngine || "bing")
          setBrowserDefaultZoom(settings.browserDefaultZoom)
        })
        .catch(console.error)
    }
    apply()
    window.addEventListener("vessel:settings-saved", apply)
    const media = matchMedia("(prefers-color-scheme: dark)")
    media.addEventListener("change", apply)
    return () => {
      media.removeEventListener("change", apply)
      window.removeEventListener("vessel:settings-saved", apply)
    }
  }, [])
  useEffect(() => {
    if (loginEntry) return
    let queue = Promise.resolve()

    /** Opens open. */
    const open = (path: string) => {
      queue = queue
        .then(async () => {
          const entry = await window.electronAPI.getExternalPathInfo(path)
          if (entry.kind === "file" && /\.(pdf|docx?|docs|xlsx?|pptx?|odt|ods|odp|csv)$/i.test(entry.name)) {
            const pending = JSON.parse(sessionStorage.getItem("office-pending-paths") || "[]") as string[]
            sessionStorage.setItem("office-pending-paths", JSON.stringify([...pending, entry.path]))
            window.dispatchEvent(new Event("vessel:office-open"))
            await router.push("/office")
            return
          }
          if (entry.kind === "file") {
            addTransitFile(entry.root, entry.path, entry.name)
            return
          }
          const project = { name: entry.name, path: entry.path }
          const projects = (await window.electronAPI.getAppState<Array<typeof project>>("project-library")) || []
          if (!projects.some((item) => item.path === entry.path)) await window.electronAPI.setAppState("project-library", [...projects, project])
          selectResourceProject(project)
          window.dispatchEvent(new Event("vessel:resource-changed"))
          await router.push("/resources")
          await new Promise((resolve) => setTimeout(resolve, 30))
        })
        .catch((error) => {
          toast.error(String(error))
        })
    }

    /** Performs the drag operation. */
    const drag = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault()
    }

    /** Performs the drop operation. */
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer?.files.length) return
      event.preventDefault()
      for (const file of event.dataTransfer.files) {
        const path = window.electronAPI.getDroppedFilePath(file)
        if (path) open(path)
      }
    }
    window.addEventListener("dragover", drag)
    window.addEventListener("drop", drop)
    const unsubscribe = window.electronAPI.onOpenMarkdown(open)
    void window.electronAPI
      .takePendingMarkdownFiles()
      .then(async (paths) => {
        if (paths.length) {
          paths.forEach(open)
          return
        }
        if (window.location.hash && window.location.hash !== "#/" && window.location.hash !== "#") return
        const domainChanged = new URLSearchParams(window.location.search).has('dataDomain')
        // Login-domain restoration already ran under the boot loading screen, before route rendering.
        if (domainChanged) return
        if (hasSavedStartupRoute()) return
        const last = await window.electronAPI.getAppState<WorkspaceData>("workspace-last")
        if (last?.path) {
          localStorage.setItem("app_current_workspace", JSON.stringify(last))
          void router.push("/editor")
        }
      })
      .catch(console.error)
    return () => {
      unsubscribe()
      window.removeEventListener("dragover", drag)
      window.removeEventListener("drop", drop)
    }
  }, [router, loginEntry])

  return (
    <>
      <TopSearch />
      <Toaster
        position="bottom-right"
        closeButton
      />

      <DevTool />
      <CommandPalette />
      <NativeFileMenu />
      <GitAuthDialog />

      <BrowserSaveNotifications />
      <ActivityDockLayout>
        <BrowserKeepAlive />
        <OfficeKeepAlive />
        <WorkspaceRouteCache />
      </ActivityDockLayout>
      <TransitPanel />
    </>
  )
}

export default App
