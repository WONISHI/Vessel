import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import { VirtualTree, type VirtualTreeRow } from "@/components/ui/tree"
import FileTreeItem from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/file-tree-item"
import { sortWorkspaceNodes, type FileSortBy, type FileSortOrder } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/utils"
import "@/components/workspace/components/layout-aside/layout-workspace-sidebar/resource-tree-selection.css"
import type { WorkspaceNode } from "@/components/workspace/types/workspace"
import { FileIconScope } from "@/features/file-icons/state"
import { useDirectoryTreeLayout } from "@/features/directory-tree/state"
import { useResourceStickyScroll } from "@/features/directory-tree/use-resource-sticky-scroll"
import { refreshGitDecorations } from "@/features/git-decorations"

type Directory = { nodes?: WorkspaceNode[]; error?: string }

/** The resource library's row, icon, selection, indentation and virtual tree components, without file mutation actions. */
export function GitHistoryFileTree({ root, selected, expanded, onSelect, onExpand, refresh }: {
  root: string; selected: string; expanded: string[]; onSelect: (path: string) => void; onExpand: (path: string, open: boolean) => void; refresh: number
}) {
  const layout = useDirectoryTreeLayout("resources")
  const sticky = useResourceStickyScroll(true)
  const [sort] = useState(() => {
    const by = localStorage.getItem("vessel:file-sort-by")
    return { by: (["auto", "name", "ctime", "mtime"].includes(by || "") ? by : "auto") as FileSortBy, order: (localStorage.getItem("vessel:file-sort-order") === "desc" ? "desc" : "asc") as FileSortOrder }
  })
  const [windowActive, setWindowActive] = useState(() => document.hasFocus())
  useEffect(() => {
    const focus = () => setWindowActive(true), blur = () => setWindowActive(false)
    window.addEventListener("focus", focus)
    window.addEventListener("blur", blur)
    return () => { window.removeEventListener("focus", focus); window.removeEventListener("blur", blur) }
  }, [])
  const [directories, setDirectories] = useState<Record<string, Directory>>({})
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const pending = useRef(new Map<string, Promise<void>>())
  const previousRefresh = useRef(refresh)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const load = useCallback((path: string) => {
    const running = pending.current.get(path)
    if (running) return running
    const request = window.electronAPI.readWorkspaceDirectory(root, path, { respectGitIgnore: true, hideAttachmentFolders: true, metadata: sort.by === "ctime" || sort.by === "mtime" })
      .then(nodes => { if (alive.current) setDirectories(previous => ({ ...previous, [path]: { nodes: sortWorkspaceNodes(nodes, sort.by, sort.order) } })) })
      .catch(error => { if (alive.current) setDirectories(previous => ({ ...previous, [path]: { error: String(error) } })) })
      .finally(() => pending.current.delete(path))
    pending.current.set(path, request)
    return request
  }, [root, sort])
  useEffect(() => {
    if (!directories[root]) void load(root)
    for (const path of expanded) if (!directories[path]) void load(path)
  }, [root, expanded, directories, load])
  useEffect(() => {
    const update = () => { void refreshGitDecorations(root) }
    update()
    window.addEventListener("vessel:git-changed", update)
    window.addEventListener("focus", update)
    return () => { window.removeEventListener("vessel:git-changed", update); window.removeEventListener("focus", update) }
  }, [root])
  useEffect(() => {
    if (refresh === previousRefresh.current) return
    previousRefresh.current = refresh
    for (const path of [root, ...expanded]) void load(path)
  }, [refresh, root, expanded, load])
  useEffect(() => window.electronAPI.onFilesChanged?.((directory, changes) => {
    if (directory !== root) return
    if (changes.some(change => /(?:^|[\\/])\.gitignore$/.test(change.path))) {
      for (const path of [root, ...expanded]) void load(path)
      return
    }
    const parents = new Set(changes.filter(change => change.type !== "update").map(change => change.path.replace(/[\\/][^\\/]+$/, "")))
    for (const parent of parents) if (parent === root || expanded.includes(parent)) void load(parent)
  }), [root, expanded, load])
  const rows = useMemo(() => {
    const rows: VirtualTreeRow<WorkspaceNode>[] = []
    const append = (nodes: WorkspaceNode[], depth = 0) => {
      for (const node of nodes) {
        const open = node.type === "directory" && expanded.includes(node.path)
        rows.push({ id: node.path, item: node, depth, expanded: node.type === "directory" ? open : undefined })
        if (open) append(directories[node.path]?.nodes ?? [], depth + 1)
      }
    }
    append(directories[root]?.nodes ?? [])
    return rows
  }, [directories, expanded, root])
  return <FileIconScope.Provider value="resources">
    <ScrollArea viewportRef={setViewport} className="min-h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block">
      <div data-resource-file-tree data-window-active={windowActive} className="min-w-0 py-1">
        {!directories[root] && <p role="status" className="p-3 text-xs text-stone-400">正在加载文件…</p>}
        {directories[root]?.error && <Button variant="ghost" className="w-full text-xs text-red-600" data-title={directories[root].error} onClick={() => void load(root)}>目录加载失败，点击重试</Button>}
        {directories[root]?.nodes?.length === 0 && <p className="p-3 text-xs text-stone-400">暂无文件</p>}
        <VirtualTree rows={rows} viewport={viewport} indent={layout.indent} rowHeight={layout.rowHeight} rowGap={layout.gap} showGuides={layout.guides} guideOffset={layout.padding + 6} fullRow stickyScroll={sticky} selectedId={selected}
          renderRow={({ item: node, expanded: open }) => <FileTreeItem rootPath={root} node={node} selected={node.path === selected} expanded={Boolean(open)} loading={Boolean(open && !directories[node.path])} error={directories[node.path]?.error}
            onActivate={() => {
              if (node.type !== "directory") { onSelect(node.path); return }
              if (directories[node.path]?.error) { void load(node.path); return }
              onExpand(node.path, !open)
            }} />}
        />
      </div>
    </ScrollArea>
  </FileIconScope.Provider>
}
