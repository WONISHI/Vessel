import { useDirectoryTreeLayout } from "@/features/directory-tree/state"
import { useResourceStickyScroll } from "@/features/directory-tree/use-resource-sticky-scroll"
import "./resource-tree-selection.css"
import { FileIconScope } from "@/features/file-icons/state"
import { treeRevealScrollTop } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/reveal-scroll"
import { useTreeDragAutoScroll } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/use-tree-drag-scroll"
import { createFileDragIntent, filesToMove } from "./file-drag-intent"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { VirtualTree, type VirtualTreeRow } from "@/components/ui/tree"
import { InlineEntryEditor, type EntryDraft } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/create-entry"
import { FileActions } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/file-actions"
import FileTreeItem from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/file-tree-item"
import { sortWorkspaceNodes, type FileSortBy, type FileSortOrder } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/utils"
import { useShowGitDecorations } from "@/features/file-icons/state"
import { refreshGitDecorations } from "@/features/git-decorations"
import { useFileChanges } from "@/components/workspace/hooks/file-changes"
import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import { useWorkspace } from "@/components/workspace/hooks/useWorkspace"
import type { WorkspaceNode } from "@/components/workspace/types/workspace"
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { toast } from "sonner"
import { useDelayedLoading } from "@/hooks/use-delayed-loading"

interface DirectoryState {
  nodes?: WorkspaceNode[]
  error?: string
  metadata?: boolean
}

const directoryCache = new Map<string, { reader: unknown; entries: Record<string, DirectoryState> }>()

/** Renders the workspace tree component. */
export default function WorkspaceTree({
  viewport,
  refreshVersion = 0,
  recent = false,
  draft,
  onDraftFinish,
  revealPath,
  revealCentered = false,
  onRevealed,
  onFileActivate,
  onActiveFileMoved,
  onCreate,
  onSearchDirectory,
  sortBy = "auto",
  sortOrder = "asc"
}: {
  onCreate?: (parent: string, kind: "file" | "directory", extension?: string) => void
  onSearchDirectory?: (path: string) => void
  viewport: HTMLElement | null
  refreshVersion?: number
  recent?: boolean
  revealPath?: string
  revealCentered?: boolean
  onRevealed?: () => void
  onFileActivate?: (path: string) => void
  onActiveFileMoved?: (path: string) => void
  draft?: EntryDraft | null
  onDraftFinish?: (created: boolean) => void
  sortBy?: FileSortBy
  sortOrder?: FileSortOrder
}) {
  const { workspace, openFiles, activeFilePath, openWorkspaceFile, renameWorkspaceTab, expandedFolders, setDirectoryExpanded } = useWorkspace()
  const layout = useDirectoryTreeLayout()
  const resourceSelection = useContext(FileIconScope) === "resources"
  const [windowActive, setWindowActive] = useState(() => document.hasFocus())
  useEffect(() => {
    if (!resourceSelection) return
    const focus = () => setWindowActive(true)
    const blur = () => setWindowActive(false)
    window.addEventListener("focus", focus)
    window.addEventListener("blur", blur)
    return () => { window.removeEventListener("focus", focus); window.removeEventListener("blur", blur) }
  }, [resourceSelection])
  const stickyScroll = useResourceStickyScroll(resourceSelection)
  const selectionRoot = useRef<HTMLDivElement>(null)
  const { rowHeight, indent, gap } = layout
  const showGit = useShowGitDecorations()
  const visible = useContext(WorkspaceVisible)
  // Git status only changes with Git activity: refresh on mount, focus and Git page events, never per edit.
  useEffect(() => {
    if (!visible || !showGit || !workspace.path) return
    const refresh = () => { void refreshGitDecorations(workspace.path) }
    refresh()
    window.addEventListener("focus", refresh)
    window.addEventListener("vessel:git-changed", refresh)
    return () => { window.removeEventListener("focus", refresh); window.removeEventListener("vessel:git-changed", refresh) }
  }, [showGit, workspace.path, visible])
  const [selection, setSelection] = useState<string[]>([])
  const anchor = useRef<string | undefined>(undefined)
  useEffect(() => {
    setSelection(activeFilePath ? [activeFilePath] : [])
    anchor.current = activeFilePath || undefined
  }, [activeFilePath])
  const [dropTarget, setDropTarget] = useState<string>()
  const [move, setMove] = useState<{ paths: string[]; destination: string }>()
  const [moving, setMoving] = useState(false)
  const [moveError, setMoveError] = useState("")
  const [renamingPath, setRenamingPath] = useState<string | null>(null)
  const [dragIntent] = useState(createFileDragIntent)
  const acceptDrag = (event: { clientX: number; clientY: number; dataTransfer: { types: readonly string[] } | null }) =>
    !event.dataTransfer?.types.includes("application/x-vessel-files") || dragIntent.accept(event.clientX, event.clientY)
  const requestMove = (paths: string[], destination: string) => {
    const movable = filesToMove(paths, destination)
    if (!movable.length) return
    setMoveError("")
    setMove({ paths: movable, destination })
  }

  useTreeDragAutoScroll({
    viewport,
    acceptDrag,
    onHoverPath: (path) => setDropTarget(path),
    onDropRoot: (event) => {
      setDropTarget(undefined)
      const internal = event.dataTransfer?.getData("application/x-vessel-files")
      if (internal) {
        try {
          const paths = JSON.parse(internal)
          if (Array.isArray(paths) && paths.every((path) => typeof path === "string")) {
            requestMove(paths, workspace.path)
          }
        } catch {
          /* Ignore unrelated drag payloads. */
        }
      } else if (event.dataTransfer?.files.length) {
        const paths = Array.from(event.dataTransfer.files)
          .map((file) => window.electronAPI.getDroppedFilePath(file))
          .filter(Boolean)
        if (paths.length) void transfer(paths, workspace.path, true)
      }
    }
  })

  /** Performs the parent path operation. */
  const parentPath = (path: string) => path.replace(/[\\/][^\\/]+$/, "")
  const [directories, setDirectories] = useState<Record<string, DirectoryState>>(() => {
    const reader = typeof window !== "undefined" ? window.electronAPI?.readWorkspaceDirectory : undefined
    const cached = directoryCache.get(workspace.path)
    return cached && cached.reader === reader ? cached.entries : {}
  })
  const pending = useRef(new Map<string, { promise: Promise<void>; metadata: boolean }>())
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastScrollTime = useRef(-Infinity)
  useEffect(() => {
    if (!viewport) return
    const scrolling = () => {
      lastScrollTime.current = performance.now()
      clearTimeout(prefetchTimer.current)
    }
    viewport.addEventListener("scroll", scrolling, { passive: true })
    return () => viewport.removeEventListener("scroll", scrolling)
  }, [viewport])
  const mounted = useRef(true)

  /** Updates a directory entry in both component state and the workspace-scoped cache. */
  const updateDirectory = (path: string, entry: DirectoryState) => {
    setDirectories((state) => {
      const next = { ...state, [path]: entry }
      directoryCache.delete(workspace.path)
      directoryCache.set(workspace.path, { reader: window.electronAPI?.readWorkspaceDirectory, entries: next })
      if (directoryCache.size > 12) directoryCache.delete(directoryCache.keys().next().value!)
      return next
    })
  }
  /** 按需读取直接子节点并缓存，合并同一路径的并发请求。
   * @param path 要展开的目录路径。
   * @returns 完成缓存更新的 Promise；失败信息保留用于重试。
   */
  const needsMetadata = sortBy === "ctime" || sortBy === "mtime"
  const loadDirectoryChildren = (path: string, metadata = needsMetadata): Promise<void> => {
    const running = pending.current.get(path)
    if (running) return metadata && !running.metadata ? running.promise.then(() => loadDirectoryChildren(path, true)) : running.promise
    const request = window.electronAPI
      .readWorkspaceDirectory(workspace.path, path, { hideAttachmentFolders: true, metadata })
      .then((nodes) => {
        if (mounted.current) {
          // Hover prefetch should prepare display order too, so opening a cached
          // large directory does not move its first sort back onto the click.
          sortWorkspaceNodes(nodes, sortBy, sortOrder)
          updateDirectory(path, { nodes, metadata })
        }
      })
      .catch((error) => {
        if (mounted.current) updateDirectory(path, { error: String(error) })
      })
      .finally(() => pending.current.delete(path))
    pending.current.set(path, { promise: request, metadata })
    return request
  }
  useFileChanges((changes) => {
    const parents = new Set(changes.filter((change) => change.type !== "update").map((change) => change.path.replace(/[\\/][^\\/]+$/, "")))
    for (const parent of parents) if (parent === workspace.path || directories[parent]) void loadDirectoryChildren(parent)
  })
  useEffect(() => {
    const resumed = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== workspace.path || recent) return
      // 项目隐藏时原生监听可能已释放。重新读取根目录和展开目录，保留已有行与滚动位置。
      // 不清空目录缓存；loadDirectoryChildren 的 pending 表负责合并同目录的重复请求。
      for (const path of new Set([workspace.path, ...expandedFolders])) void loadDirectoryChildren(path)
    }
    window.addEventListener("vessel:workspace-watch-resumed", resumed)
    return () => window.removeEventListener("vessel:workspace-watch-resumed", resumed)
  }, [workspace.path, expandedFolders, recent])

  /** Performs the transfer operation. */
  const transfer = async (paths: string[], destination: string, external: boolean) => {
    setMoving(true)
    setMoveError("")
    try {
      const moved = await window.electronAPI.transferWorkspaceFiles(workspace.path, paths, destination, external)
      if (!external)
        for (const entry of moved)
          for (const file of openFiles) {
            if (file.path === entry.source || file.path.startsWith(entry.source + (entry.source.includes("\\") ? "\\" : "/"))) {
              const target = entry.target + file.path.slice(entry.source.length)
              if (file.path === activeFilePath) onActiveFileMoved?.(target)
              renameWorkspaceTab(file.path, target, file.name)
            }
          }
      await Promise.all([...new Set([destination, ...paths.map(parentPath)])].filter((path) => path === workspace.path || directories[path]).map(path => loadDirectoryChildren(path)))
      setSelection([])
      setMove(undefined)
    } catch (error) {
      if (external) toast.error(String(error))
      else setMoveError(String(error))
    } finally {
      setMoving(false)
    }
  }
  useEffect(() => {
    if (!recent && needsMetadata) {
      for (const path of new Set([workspace.path, ...expandedFolders])) {
        if (directories[path]?.nodes && !directories[path].metadata) void loadDirectoryChildren(path, true)
      }
    }
  }, [needsMetadata, directories, expandedFolders, recent])
  useEffect(() => {
    mounted.current = true
    if (!recent) {
      if (!directories[workspace.path]?.nodes) void loadDirectoryChildren(workspace.path)
      expandedFolders.forEach((path) => {
        if (!directories[path]?.nodes) void loadDirectoryChildren(path)
      })
    }
    return () => {
      mounted.current = false
      clearTimeout(prefetchTimer.current)
    }
    // Cache lifetime is scoped by the workspace/activity key in the parent.
  }, [])
  useEffect(() => {
    if (!recent)
      expandedFolders.forEach((path) => {
        if (!directories[path]) void loadDirectoryChildren(path)
      })
    // Expanded folders can arrive after the initial session restore.
  }, [expandedFolders, recent])
  useEffect(() => {
    if (!refreshVersion || recent) return
    // Keep rows and scroll position while explicit refresh reads new directory data.
    for (const path of new Set([workspace.path, ...expandedFolders])) {
      void (async () => {
        await pending.current.get(path)?.promise
        if (mounted.current) await loadDirectoryChildren(path)
      })()
    }
  }, [refreshVersion])
  const directorySettings = useRef<string | undefined>(undefined)
  useEffect(() => {
    let active = true, revision = 0
    /** Handles settings saved events. */
    const refreshDirectories = () => {
      // Refresh in place: clearing rows collapses the scroll height and resets scrollTop.
      // Keep the cached tree visible while settings (including appearance) are refreshed.
      if (!recent) {
        for (const path of new Set([workspace.path, ...expandedFolders])) {
          void (async () => {
            await pending.current.get(path)?.promise
            if (mounted.current) await loadDirectoryChildren(path)
          })()
        }
      }
    }
    const readSettings = async (refresh: boolean) => {
      const request = ++revision
      const settings = await window.electronAPI.getSettings?.().catch(() => undefined)
      if (!active || request !== revision || !settings) return
      const signature = JSON.stringify([settings.ignoredFiles, settings.attachmentLibraryEnabled, settings.attachmentFolders])
      const changed = directorySettings.current !== signature
      directorySettings.current = signature
      if (refresh && changed) refreshDirectories()
    }
    void readSettings(false)
    const handleSettingsSaved = () => { void readSettings(true) }
    window.addEventListener("vessel:settings-saved", handleSettingsSaved)
    return () => {
      active = false
      window.removeEventListener("vessel:settings-saved", handleSettingsSaved)
    }
  }, [workspace.path, expandedFolders, recent])

  const root = directories[workspace.path]
  const showRootLoading = useDelayedLoading(!recent && !root)
  const rows = useMemo(() => {
    const visible: VirtualTreeRow<WorkspaceNode>[] = []
    const expandedPaths = new Set(expandedFolders)
    // Selection, hover and drag feedback must not flatten the entire tree again.
    const append = (nodes: WorkspaceNode[], depth = 0, parent = workspace.path) => {
      if (draft?.parent === parent && draft.kind === "directory") visible.push({ id: "__draft__", item: { name: "", path: "__draft__" }, depth })
      for (const node of sortWorkspaceNodes(nodes, sortBy, sortOrder)) {
        const folder = node.type === "directory"
        const expanded = folder && expandedPaths.has(node.path)
        visible.push({ id: node.path, item: node, depth, expanded: folder ? expanded : undefined })
        if (expanded) append(directories[node.path]?.nodes ?? [], depth + 1, node.path)
      }
      if (draft?.parent === parent && draft.kind === "file") visible.push({ id: "__draft__", item: { name: "", path: "__draft__" }, depth })
    }
    append(recent ? openFiles : (root?.nodes ?? []))
    return visible
  }, [directories, expandedFolders, recent, openFiles, root?.nodes, workspace.path, draft, sortBy, sortOrder])
  const selectableRows = rows.filter(row => row.id !== "__draft__")
  const selectRange = (path: string, additive = false) => {
    let from = selectableRows.findIndex(row => row.id === anchor.current)
    const to = selectableRows.findIndex(row => row.id === path)
    if (to < 0) return
    if (from < 0) { from = to; anchor.current = path }
    const range = selectableRows.slice(Math.min(from, to), Math.max(from, to) + 1).map(row => row.id)
    setSelection(previous => additive ? [...new Set([...previous, ...range])] : range)
  }
  const keyboardSelection = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!resourceSelection || (event.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]')) return
    const element = (event.target as HTMLElement).closest<HTMLElement>('[data-node-path]')
    if (!element) return
    const current = selectableRows.findIndex(row => row.id === element.dataset.nodePath)
    if (current < 0) return
    const command = event.metaKey || event.ctrlKey
    if (command && event.key.toLowerCase() === "a") {
      event.preventDefault(); event.stopPropagation()
      if (!anchor.current) anchor.current = selectableRows[current].id
      setSelection(selectableRows.map(row => row.id))
      return
    }
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation()
      anchor.current = selectableRows[current].id
      setSelection([anchor.current]); return
    }
    if (event.key === " ") {
      event.preventDefault(); event.stopPropagation()
      const path = selectableRows[current].id
      if (event.shiftKey) selectRange(path, command)
      else {
        anchor.current = path
        setSelection(previous => previous.includes(path) ? previous.filter(item => item !== path) : [...previous, path])
      }
      return
    }
    let next = current
    if (event.key === "ArrowDown") next = Math.min(current + 1, selectableRows.length - 1)
    else if (event.key === "ArrowUp") next = Math.max(current - 1, 0)
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = selectableRows.length - 1
    else return
    if (event.altKey) return
    event.preventDefault(); event.stopPropagation()
    const path = selectableRows[next].id
    if (event.shiftKey) {
      if (!anchor.current) anchor.current = selectableRows[current].id
      selectRange(path, command)
    } else if (!command) { anchor.current = path; setSelection([path]) }
    if (viewport) {
      const index = rows.findIndex(row => row.id === path)
      viewport.scrollTo({ top: treeRevealScrollTop(index, viewport.scrollTop, viewport.clientHeight, rowHeight, gap) })
      viewport.dispatchEvent(new Event("scroll"))
    }
    requestAnimationFrame(() => {
      const node = [...(selectionRoot.current?.querySelectorAll<HTMLElement>('[data-node-path]') ?? [])].find(element => element.dataset.nodePath === path)
      node?.querySelector<HTMLButtonElement>('[data-workspace-tree-row]')?.focus({ preventScroll: true })
    })
  }
  const selectedPaths = new Set(selection)
  const selectedNodes = rows.filter((row) => selectedPaths.has(row.id)).map((row) => row.item)
  const draftIndex = rows.findIndex((row) => row.id === "__draft__")
  useEffect(() => {
    if (viewport && draftIndex >= 0) viewport.scrollTo({ top: treeRevealScrollTop(draftIndex, viewport.scrollTop, viewport.clientHeight, rowHeight, gap) })
  }, [viewport, draftIndex, draft, rowHeight, gap])
  const isRootReveal = revealPath === workspace.path
  const revealIndex = rows.findIndex((row) => row.id === revealPath)
  useLayoutEffect(() => {
    if (viewport && isRootReveal && !draft) {
      viewport.scrollTo({ top: 0, left: 0, behavior: "instant" })
      setSelection([])
      onRevealed?.()
    } else if (viewport && revealIndex >= 0 && !draft && revealPath) {
      const stickyInset = stickyScroll && !recent && !renamingPath ? Math.min(rows[revealIndex].depth, Math.floor(viewport.clientHeight * .4 / (rowHeight + gap))) * (rowHeight + gap) : 0
      const top = revealCentered ? Math.max(0, revealIndex * (rowHeight + gap) + rowHeight / 2 - viewport.clientHeight / 2) : treeRevealScrollTop(revealIndex, viewport.scrollTop, viewport.clientHeight, rowHeight, gap, stickyInset)
      if (top !== viewport.scrollTop) viewport.scrollTo({ top, behavior: "instant" })
      viewport.dispatchEvent(new Event("vessel:tree-reveal"))
      setSelection([revealPath])
      onRevealed?.()
    }
  }, [viewport, isRootReveal, revealIndex, revealPath, revealCentered, draft, onRevealed, rowHeight, gap, stickyScroll, recent, renamingPath, rows])
  if (!recent && !root)
    return (
      <div
        role={showRootLoading ? "status" : undefined}
        aria-label={showRootLoading ? "正在加载目录" : undefined}
        className="space-y-3 p-3 text-xs text-stone-400"
      >
        {showRootLoading && <><span className="sr-only">正在加载目录…</span>
        {Array.from({ length: 8 }, (_, index) => <div key={index} aria-hidden="true" className="flex items-center gap-2"><Skeleton className="size-4 shrink-0" /><Skeleton className={index % 2 ? "h-4 w-3/5" : "h-4 w-4/5"} /></div>)}</>}
      </div>
    )
  if (!recent && root?.error)
    return (
      <Button
        variant="ghost"
        data-title={root.error}
        onClick={() => void loadDirectoryChildren(workspace.path)}
        className="w-full text-xs text-red-500"
      >
        目录加载失败，点击重试
      </Button>
    )
  if (!rows.length) return <p className="p-2 text-xs text-stone-400">暂无文件</p>
  return (
    <>
      <div ref={selectionRoot} data-resource-file-tree={resourceSelection ? "" : undefined} data-window-active={resourceSelection ? windowActive : undefined} onKeyDown={keyboardSelection}>
      <VirtualTree
        stickyScroll={stickyScroll && !recent && !draft && !renamingPath}
        rows={rows}
        indent={indent}
        rowHeight={rowHeight}
        rowGap={gap}
        showGuides={layout.guides}
        guideOffset={layout.padding + 6}
        fullRow
        viewport={viewport}
        selectedId={draft ? "__draft__" : activeFilePath}
        selectedIds={resourceSelection ? selection : undefined}
        renderRow={({ item: node, expanded }) =>
          node.path === "__draft__" && draft ? (
            <InlineEntryEditor
              draft={draft}
              onFinish={(created) => {
                if (created && draft) {
                  void loadDirectoryChildren(draft.parent)
                }
                onDraftFinish?.(created)
              }}
            />
          ) : (
            <div
              data-node-path={node.path}
              onPointerEnter={() => {
                clearTimeout(prefetchTimer.current)
                if (!recent && node.type === "directory" && !directories[node.path]?.nodes && performance.now() - lastScrollTime.current >= 120) {
                  prefetchTimer.current = setTimeout(() => {
                    if (performance.now() - lastScrollTime.current >= 120) void loadDirectoryChildren(node.path)
                  }, 80)
                }
              }}
              onPointerLeave={() => clearTimeout(prefetchTimer.current)}
              onFocusCapture={() => {
                if (!recent && node.type === "directory" && !directories[node.path]?.nodes) void loadDirectoryChildren(node.path)
              }}
              onContextMenuCapture={() => { if (!selection.includes(node.path)) setSelection([node.path]) }}
              onPointerDownCapture={event => {
                if (event.button === 0) dragIntent.press(node.path, event.clientX, event.clientY)
              }}
              draggable={renamingPath !== node.path}
              onDragStart={(event) => {
                if (renamingPath) {
                  event.preventDefault()
                  return
                }
                const target = event.target as HTMLElement | null
                if (target?.closest('input, textarea, form, [contenteditable="true"]')) {
                  event.preventDefault()
                  return
                }
                const paths = selection.includes(node.path) ? selection : [node.path]
                dragIntent.start(node.path, event.clientX, event.clientY)
                setSelection(paths)
                event.dataTransfer.setData("application/x-vessel-files", JSON.stringify(paths))
                event.dataTransfer.effectAllowed = "move"
              }}
              onDragEnd={() => { dragIntent.reset(); setDropTarget(undefined) }}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes("application/x-vessel-files") && !event.dataTransfer.types.includes("Files")) return
                if (!acceptDrag(event)) { event.dataTransfer.dropEffect = "none"; setDropTarget(undefined); return }
                event.preventDefault()
                event.dataTransfer.dropEffect = event.dataTransfer.types.includes("application/x-vessel-files") ? "move" : "copy"
                setDropTarget(node.path)
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node)) return
                setDropTarget(undefined)
              }}
              onDrop={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setDropTarget(undefined)
                if (!acceptDrag(event)) return
                const destination = node.type === "directory" ? node.path : parentPath(node.path)
                const internal = event.dataTransfer.getData("application/x-vessel-files")
                if (internal) {
                  try {
                    const paths = JSON.parse(internal)
                    if (Array.isArray(paths) && paths.every((path) => typeof path === "string")) {
                      requestMove(paths, destination)
                    }
                  } catch {
                    /* Ignore unrelated drag payloads. */
                  }
                } else {
                  const paths = Array.from(event.dataTransfer.files)
                    .map((file) => window.electronAPI.getDroppedFilePath(file))
                    .filter(Boolean)
                  if (paths.length) void transfer(paths, destination, true)
                }
              }}
              className={dropTarget === node.path ? "rounded-md ring-2 ring-green-500" : undefined}
            >
              <FileActions
                node={node}
                selectedNodes={selectedNodes}
                onRenamingChange={(isRenaming) => setRenamingPath(isRenaming ? node.path : null)}
                onSearchDirectory={onSearchDirectory}
                onCreate={(kind, extension) => {
                  setDirectoryExpanded(node.path, true)
                  void loadDirectoryChildren(node.path)
                  onCreate?.(node.path, kind, extension)
                }}
                onChanged={() => {
                  const changed = selectedPaths.has(node.path) ? selectedNodes : [node]
                  const parents = new Set(changed.map((item) => parentPath(item.path) || workspace.path))
                  parents.forEach((path) => { void loadDirectoryChildren(path) })
                }}
              >
                <FileTreeItem
                  rootPath={workspace.path}
                  node={node}
                  selected={resourceSelection ? selection.includes(node.path) : selection.includes(node.path) || (!selection.length && node.path === activeFilePath)}
                  expanded={Boolean(expanded)}
                  loading={Boolean(expanded && !directories[node.path])}
                  error={directories[node.path]?.error}
                  onActivate={(event) => {
                    clearTimeout(prefetchTimer.current)
                    if (event.shiftKey) {
                      selectRange(node.path, event.metaKey || event.ctrlKey)
                      return
                    }
                    anchor.current = node.path
                    if (event.metaKey || event.ctrlKey) {
                      setSelection((value) => (value.includes(node.path) ? value.filter((path) => path !== node.path) : [...value, node.path]))
                      return
                    }
                    setSelection([node.path])
                    if (node.type !== "directory") {
                      onFileActivate?.(node.path)
                      openWorkspaceFile(node)
                      return
                    }
                    if (directories[node.path]?.error) {
                      void loadDirectoryChildren(node.path)
                      return
                    }
                    setDirectoryExpanded(node.path, !expanded)
                    if (!expanded && !directories[node.path]?.nodes) void loadDirectoryChildren(node.path)
                  }}
                />
              </FileActions>
            </div>
          )
        }
      />
      </div>
      <ConfirmDialog
        tone="primary"
        open={!!move}
        onOpenChange={(open) => {
          if (!open && !moving) setMove(undefined)
        }}
        title="移动文件？"
        description={move ? `将${move.paths.length === 1 ? "“" + move.paths[0].split(/[\\/]/).pop() + "”" : move.paths.length + " 个项目"}移动到“${move.destination.split(/[\\/]/).pop()}”文件夹？` : ""}
        confirmText="确认移动"
        busy={moving}
        error={moveError}
        onConfirm={() => {
          if (move) void transfer(move.paths, move.destination, false)
        }}
      />
    </>
  )
}
