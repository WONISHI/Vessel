import { gitGraphTabRoot } from "../../../../../shared/git-graph-tab"
import { SEARCH_OPEN_FILES_REQUEST, type SearchOpenFilesRequest } from "@/pages/search/use-open-search-files"
import type { FilePickerRequest } from "@/components/workspace-file-picker/types"
import { useDirectoryWatch, useFileChanges } from "@/components/workspace/hooks/file-changes"
import { useWorkspaceSessionPersistence } from "@/components/workspace/hooks/use-workspace-session-persistence"
import type { WorkspaceContextType, WorkspaceData, WorkspaceNode } from "@/components/workspace/types/workspace"
import { getFileExtension } from "@vessel/utils"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"

/**
 * 管理工作区标签、当前文件与目录展开状态，实现侧栏和主区联动。
 * @param workspace 当前工作区数据。
 * @returns 提供给页面 Context 的受控状态与操作方法。
 */
export function useWorkspaceController(workspace: WorkspaceData, initialFile?: string, scope: "workspace" | "resources" = "workspace", preview = false, active = true): WorkspaceContextType {
  const activeRef = useRef(active)
  useLayoutEffect(() => {
    activeRef.current = active
  }, [active])
  const initialFileRef = useRef(initialFile)
  const initialFileConsumed = useRef(false)
  const base = scope === "resources" ? "/resources" : "/editor"
  useDirectoryWatch(workspace.path, active)
  const navigate = useNavigate()

  /** Returns file route. */
  const getFileRoute = (filePath: string) => {
    if (scope === "workspace" && (new URLSearchParams(window.location.search).has("external") || (initialFile && filePath === initialFile))) {
      return `/editor/file?external=${encodeURIComponent(filePath)}`
    }
    return `${base}/file`
  }

  const [openFiles, setOpenFiles] = useState<WorkspaceNode[]>(() => (initialFile ? [{ name: initialFile.split(/[\\/]/).pop() || initialFile, path: initialFile }] : []))
  const [activeFilePath, setActiveFilePath] = useState(initialFile || "")
  const [expandedFolders, setExpandedFolders] = useState<string[]>([])
  const navigateRef = useRef(navigate)
  useEffect(() => {
    navigateRef.current = navigate
  }, [navigate])
  const [sessionKey, setSessionKey] = useState("")
  useEffect(() => {
    let cancelled = false

    /** Restores restore. */
    const restore = async () => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(workspace.path))
      if (cancelled) return
      const key = `${scope}-tabs:` + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("")
      const saved = await window.electronAPI.getWorkspaceSession<{ files: WorkspaceNode[]; active: string; expanded?: string[] }>(key)
      if (cancelled) return
      // Restore the tree before checking missing/moved editor files.
      setExpandedFolders(Array.isArray(saved?.expanded) ? saved.expanded.filter(path => typeof path === "string") : [])

      const pendingInitialFile = !initialFileConsumed.current ? initialFileRef.current : undefined
      if (pendingInitialFile) {
        initialFileConsumed.current = true
        try {
          const stored = JSON.parse(localStorage.getItem("resource_current_project") || "null")
          if (stored?.initialFile) {
            delete stored.initialFile
            localStorage.setItem("resource_current_project", JSON.stringify(stored))
          }
        } catch {}
      }

      if (saved && Array.isArray(saved.files)) {
        let files = saved.files.filter((file) => typeof file.path === "string" && typeof file.name === "string")
        files = files.filter((file) => !file.path.replace(/\\/g, "/").includes("/src/shared/"))
        // Recovering moved editor tabs can scan the project; skip it for previews.
        const recovered = preview ? undefined : await window.electronAPI.restoreWorkspaceTabs?.(workspace.path, files.map((file) => file.path))
        if (cancelled) return
        if (recovered) {
          files = files.flatMap((file) => {
            const path = recovered[file.path]
            return path ? [{ ...file, path, name: gitGraphTabRoot(path) ? "Git Graph" : path.split(/[\\/]/).pop() || file.name }] : []
          }).filter((file, index, all) => all.findIndex((item) => item.path === file.path) === index)
        }

        if (pendingInitialFile) {
          if (!files.some((item) => item.path === pendingInitialFile)) {
            files = [...files, { path: pendingInitialFile, name: pendingInitialFile.split(/[\\/]/).pop() || pendingInitialFile }]
          }
          setOpenFiles(files)
          setActiveFilePath(pendingInitialFile)
          if (!preview && activeRef.current) navigateRef.current(getFileRoute(pendingInitialFile), { replace: true })
        } else {
          setOpenFiles(files)
          let activePath = recovered ? recovered[saved.active] || "" : saved.active
          if (activePath && activePath.replace(/\\/g, "/").includes("/src/shared/")) {
            activePath = files[0]?.path || ""
          }
          if (activePath && files.some((file) => file.path === activePath)) {
            setActiveFilePath(activePath)
            if (!preview && activeRef.current) navigateRef.current(getFileRoute(activePath), { replace: true })
          } else if (files.length > 0) {
            setActiveFilePath(files[0].path)
            if (!preview && activeRef.current) navigateRef.current(getFileRoute(files[0].path), { replace: true })
          } else {
            setActiveFilePath("")
            if (!preview && activeRef.current) navigateRef.current(base, { replace: true })
          }
        }
      } else if (pendingInitialFile) {
        const files = [{ path: pendingInitialFile, name: pendingInitialFile.split(/[\\/]/).pop() || pendingInitialFile }]
        setOpenFiles(files)
        setActiveFilePath(pendingInitialFile)
        if (!preview && activeRef.current) navigateRef.current(getFileRoute(pendingInitialFile), { replace: true })
      }
      if (!cancelled && !preview) {
        setSessionKey(key)
        void window.electronAPI.setAppState(`${scope}-last`, { name: workspace.name, path: workspace.path, files: [] })
          .catch((error) => console.error("保存最近工作区失败", error))
      }
    }
    void restore().catch((error) => console.error("恢复工作区标签失败", error))
    return () => {
      cancelled = true
    }
  }, [workspace.path, workspace.name, scope, base, preview])
  useWorkspaceSessionPersistence(sessionKey, openFiles, activeFilePath, expandedFolders)
  const lastRequestedFile = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!initialFile || !active || lastRequestedFile.current === initialFile) return
    lastRequestedFile.current = initialFile
    initialFileRef.current = initialFile
    initialFileConsumed.current = true
    try {
      const stored = JSON.parse(localStorage.getItem("resource_current_project") || "null")
      if (stored?.initialFile) {
        delete stored.initialFile
        localStorage.setItem("resource_current_project", JSON.stringify(stored))
      }
    } catch {}
    setOpenFiles((files) => (files.some((file) => file.path === initialFile) ? files : [...files, { path: initialFile, name: initialFile.split(/[\\/]/).pop() || initialFile }]))
    setActiveFilePath(initialFile)
    if (!preview && activeRef.current) navigateRef.current(getFileRoute(initialFile))
  }, [initialFile, active, base, preview])
  /** 更新目录展开集合，供懒加载树切换可见层级。
   * @param path 目录的唯一文件系统路径。
   * @param open 是否展开目录。 */
  const setDirectoryExpanded = (path: string, open: boolean) => setExpandedFolders((current) => (open ? [...new Set([...current, path])] : current.filter((item) => item !== path)))
  /** 清除当前文件选择并返回工作区首页，保留已打开的标签。 */
  const navigateToWorkspaceHome = () => {
    setActiveFilePath("")
    if (!preview && activeRef.current) navigate(base)
  }
  /** 激活文件标签，避免重复添加，并导航至文件内容路由。
   * @param file 要打开的文件节点。 */
  const openWorkspaceFile = (file: WorkspaceNode) => {
    setOpenFiles((current) => (current.some((item) => item.path === file.path) ? current : [...current, file]))
    setActiveFilePath(file.path)
    if (!preview && activeRef.current) navigate(getFileRoute(file.path))
  }
  useEffect(() => {
    const provideSearchFiles = (event: Event) => {
      const request = (event as CustomEvent<SearchOpenFilesRequest>).detail
      if (!preview && request.root === workspace.path) request.provide(openFiles.map(file => file.path))
    }
    window.addEventListener(SEARCH_OPEN_FILES_REQUEST, provideSearchFiles)
    window.dispatchEvent(new Event("vessel:file-menu-refresh"))
    return () => window.removeEventListener(SEARCH_OPEN_FILES_REQUEST, provideSearchFiles)
  }, [workspace.path, openFiles, preview])
  useEffect(() => {
    /** Supplies only the visible workspace's tabs and navigation callback to the global command palette. */
    const provideFiles = (event: Event) => {
      const request = event as CustomEvent<FilePickerRequest>
      if (preview || !activeRef.current || (request.detail.scope && request.detail.scope !== scope)) return
      request.detail({ scope, root: workspace.path, files: openFiles, openFile: (file) => {
        openWorkspaceFile(file)
        if (!activeRef.current) navigate(getFileRoute(file.path))
      }, activePath: activeFilePath, closeFile: closeWorkspaceFile })
    }
    window.addEventListener("vessel:request-workspace-files", provideFiles)
    window.dispatchEvent(new Event("vessel:file-menu-refresh"))
    return () => window.removeEventListener("vessel:request-workspace-files", provideFiles)
  }, [workspace.path, openFiles, preview, active, activeFilePath])
  /** 关闭指定标签；关闭当前标签时优先选择左侧标签，否则返回首页。
   * @param path 要关闭的文件路径。 */
  const closeWorkspaceFile = (path: string) => {
    if (initialFileRef.current === path) {
      initialFileRef.current = undefined
      initialFileConsumed.current = true
    }
    if (lastRequestedFile.current === path) {
      lastRequestedFile.current = undefined
    }
    const index = openFiles.findIndex((file) => file.path === path)
    const remaining = openFiles.filter((file) => file.path !== path)
    setOpenFiles(remaining)
    if (path === activeFilePath) {
      const next = remaining[Math.max(0, index - 1)]
      if (next) {
        setActiveFilePath(next.path)
        if (!preview && activeRef.current) navigate(getFileRoute(next.path))
      } else navigateToWorkspaceHome()
    }
  }
  /** 批量关闭标签并一次更新列表，避免连续关闭时使用过期状态。 */
  const closeWorkspaceFiles = (paths: string[]) => {
    const removed = new Set(paths)
    if (initialFileRef.current && removed.has(initialFileRef.current)) {
      initialFileRef.current = undefined
      initialFileConsumed.current = true
    }
    if (lastRequestedFile.current && removed.has(lastRequestedFile.current)) {
      lastRequestedFile.current = undefined
    }
    const remaining = openFiles.filter((file) => !removed.has(file.path))
    setOpenFiles(remaining)
    if (removed.has(activeFilePath)) {
      const next = remaining[0]
      if (next) {
        setActiveFilePath(next.path)
        if (!preview && activeRef.current) navigate(getFileRoute(next.path))
      } else navigateToWorkspaceHome()
    }
  }
  useFileChanges((changes) => {
    const deleted = changes.filter((change) => change.type === "delete")
    const removed = openFiles.filter((file) => deleted.some((change) => file.path === change.path || file.path.startsWith(change.path + "/") || file.path.startsWith(change.path + "\\"))).map((file) => file.path)
    if (removed.length) closeWorkspaceFiles(removed)
    setExpandedFolders((current) => current.filter((path) => !deleted.some((change) => path === change.path || path.startsWith(change.path + "/"))))
  })
  return {
    /** Renames workspace tab. */
    renameWorkspaceTab: (path, newPath, name) => {
      setOpenFiles((files) => files.map((file) => (file.path === path ? { ...file, path: newPath, name } : file)))
      if (activeFilePath === path) setActiveFilePath(newPath)
    },
    workspace,
    activeFilePath,
    openFiles,
    expandedFolders,
    openWorkspaceFile,
    closeWorkspaceFile,
    closeWorkspaceFiles,
    navigateToWorkspaceHome,
    setDirectoryExpanded,
    fileType: getFileExtension(activeFilePath),

    /** Performs the expand directory operation. */
    expandDirectory: (path) => setDirectoryExpanded(path, true)
  }
}
