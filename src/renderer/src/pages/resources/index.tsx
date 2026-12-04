import { transitionPage } from "@/lib/page-transition"
import { rememberOpenedResourceProject } from "./opened-projects"
import Layout from "@/components/layout/index"
import ActivityBar from "@/components/layout/activity-bar/index"
import { ProjectLibrary } from "@/components/workspace/components/layout-aside/project-library/components/project-library"
import { RouteLoading } from "@/components/ui/route-loading"
import { useNavigate } from "react-router-dom"
import WorkspacePage from "@/components/workspace/index"
import type { WorkspaceData } from "@vessel/type"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { readLibraryMeta, rememberLibraryProject } from "./library-state"
import { readSelectedResourceProject, restoreSelectedResourceProject, selectResourceProject } from "./current-project"

function EmptyResourceLibrary({ onAdded }: { onAdded: (project: { name: string; path: string }) => void }) {
  const navigate = useNavigate()
  return <Layout aside={<ActivityBar activity="resources" onActivityChange={id => navigate(id === 'files' ? '/editor' : id === 'tools' ? '/devtools' : id === 'postman' ? '/api-client' : `/${id}`)} />}>
    <div className="min-w-0 flex-1"><ProjectLibrary pinned onPin={() => {}} onProjectAdded={onAdded} /></div>
  </Layout>
}

/** Renders the resource route component. */
export function ResourceRoute() {
  const [project, setProject] = useState(readSelectedResourceProject)
  const [restoring, setRestoring] = useState(() => !readSelectedResourceProject())
  const currentPath = useRef(project?.path)
  useLayoutEffect(() => { currentPath.current = project?.path }, [project?.path])
  useEffect(() => {
    if (!restoring) return
    let disposed = false
    void restoreSelectedResourceProject().then(async restored => {
      if (disposed || currentPath.current) return
      if (restored) { setProject(restored); return }
      const [saved, last] = await Promise.all([
        window.electronAPI.getAppState<Array<{ name: string; path: string }>>('project-library'),
        window.electronAPI.getAppState<{ path: string }>('resources-last').catch(() => null)
      ])
      if (disposed || currentPath.current) return
      const current = readSelectedResourceProject()
      if (current) { setProject(current); return }
      const projects = Array.isArray(saved) ? saved.filter(item => typeof item?.name === 'string' && item.name && typeof item.path === 'string' && item.path) : []
      const selected = projects.find(item => item.path === last?.path)
        ?? projects.find(item => item.path === readLibraryMeta().lastPinned?.path) ?? projects[0]
      if (selected) setProject(selectResourceProject(selected))
    }).catch(error => { if (!disposed) console.error('读取项目资源库失败', error) }).finally(() => { if (!disposed) setRestoring(false) })
    return () => { disposed = true }
  }, [restoring])
  useEffect(() => {
    if (project?.path && project.name) { rememberLibraryProject(project); rememberOpenedResourceProject(project) }
  }, [project?.path, project?.name])
  useEffect(() => {
    /** Refreshes the current state. */
    const update = () => {
      const next = readSelectedResourceProject()
      if (next) { rememberLibraryProject(next); rememberOpenedResourceProject(next) }
      if (next?.path === currentPath.current) setProject(next)
      else void transitionPage(() => setProject(next), "resources", { contentReady: true }).catch(error => console.error("项目切换动效失败", error))
    }
    window.addEventListener("vessel:resource-changed", update)
    return () => window.removeEventListener("vessel:resource-changed", update)
  }, [])
  const [visited, setVisited] = useState<Record<string, WorkspaceData>>({})
  // 2026-12 性能优化：项目切换只隐藏 DOM 会保留整棵工作区及其后台任务，需同时限制挂载数量。
  // 这里的保护状态由工作区上报；尚未上报时也不能假定安全，避免恢复会话期间误卸载 Office。
  const protection = useRef(new Map<string, boolean>())
  const [cacheRevision, setCacheRevision] = useState(0)
  const reportProtection = useCallback((path: string, protectedEditor: boolean) => {
    if (protection.current.get(path) === protectedEditor) return
    protection.current.set(path, protectedEditor)
    setCacheRevision(value => value + 1)
  }, [])
  if (project && !visited[project.path]) setVisited((previous) => ({ ...previous, [project.path]: { name: project.name, path: project.path, files: [] } }))
  useEffect(() => {
    // 按访问顺序保留最近三个项目；当前项目和 Office/绘图项目不参与淘汰，故三是软上限。
    // 可淘汰编辑器沿用 document-cache 的判定：文本草稿/视图由 document-session 保留，标签由会话恢复。
    // 修改淘汰规则时同时核对 resource-project-sessions.test.tsx，不能只按数量强制卸载所有编辑器。
    setVisited(previous => {
      const entries = Object.entries(previous)
      const current = entries.find(([path]) => path === project?.path)
      const ordered = [...entries.filter(([path]) => path !== project?.path), ...(current ? [current] : [])]
      let remaining = ordered.length
      const retained = ordered.filter(([path]) => {
        if (remaining <= 3 || path === project?.path || protection.current.get(path) !== false) return true
        protection.current.delete(path)
        remaining--
        return false
      })
      return retained.every(([path], index) => entries[index]?.[0] === path) && retained.length === entries.length ? previous : Object.fromEntries(retained)
    })
  }, [project?.path, cacheRevision])

  useEffect(() => {
    if (project?.initialFile) {
      try {
        const stored = JSON.parse(localStorage.getItem("resource_current_project") || "null")
        if (stored?.initialFile) {
          delete stored.initialFile
          localStorage.setItem("resource_current_project", JSON.stringify(stored))
        }
      } catch {}
      setProject((current) => (current ? { ...current, initialFile: undefined } : null))
    }
  }, [project])

  return (
    <>
      {Object.values(visited).map((entry) => (
        <div
          key={entry.path}
          hidden={entry.path !== project?.path}
          style={{ display: entry.path === project?.path ? "contents" : "none" }}
        >
          <WorkspacePage
            workspace={entry}
            initialFile={entry.path === project?.path ? project.initialFile : undefined}
            scope="resources"
            active={entry.path === project?.path}
            onCacheProtectionChange={reportProtection}
          />
        </div>
      ))}
      {!project && (restoring ? <RouteLoading activity="resources" skeleton /> : <EmptyResourceLibrary onAdded={data => setProject({ ...data, files: [] })} />)}
    </>
  )
}
