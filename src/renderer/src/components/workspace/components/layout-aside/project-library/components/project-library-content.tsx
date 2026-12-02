import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu"
import WorkspaceTree from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/workspace-tree"
import { Project, projectCache } from "@/components/workspace/components/layout-aside/project-library/components/project-library-shared"
import { useWorkspace } from "@/components/workspace/hooks/useWorkspace"
import { GitDecorationScope } from "@/features/file-icons/state"
import { readLibraryMeta, rememberLibraryProject, updateLibraryMeta } from "@/pages/resources/library-state"
import { clearSelectedResourceProject, selectResourceProject } from "@/pages/resources/current-project"
import { Ellipsis, ExternalLink, FolderOpen, HardDrive, HardDriveUpload, Plus, RefreshCw, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useProjectSwitchConfirmation } from "@/pages/resources/use-project-switch-confirmation"

/** Renders the project library content component. */
export function ProjectLibraryContent({ pinned, onPin, onSelect }: { pinned: boolean; onPin: () => void; onSelect: (project: Project) => void }) {
  const { requestSwitch, confirmation } = useProjectSwitchConfirmation()
  const { workspace } = useWorkspace()
  const [openingEditor, setOpeningEditor] = useState(false)
  const [projects, setProjects] = useState<Project[]>(() => projectCache.projects ?? [])
  const [error, setError] = useState("")
  const [ready, setReady] = useState(() => projectCache.projects !== null)
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [revision, setRevision] = useState(0)
  const writes = useRef(Promise.resolve())
  useEffect(() => {
    let cancelled = false
    void window.electronAPI
      .getAppState<Project[]>("project-library")
      .then((saved) => {
        if (cancelled) return
        const valid = Array.isArray(saved) ? saved.filter((p) => typeof p.path === "string" && typeof p.name === "string") : []
        projectCache.projects = valid
        setProjects(valid)
        setReady(true)
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(String(reason))
          setReady(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [workspace.path, workspace.name])
  useEffect(() => {
    if (ready) projectCache.projects = projects
    if (ready) updateLibraryMeta({ count: projects.length })
    if (ready)
      writes.current = writes.current
        .catch(() => {})
        .then(() => window.electronAPI.setAppState("project-library", projects))
        .catch((reason) => setError(String(reason)))
  }, [projects, ready])

  /** Performs the activate operation. */
  const activate = (project: Project) => {
    rememberLibraryProject(project)
    selectResourceProject(project)
    window.dispatchEvent(new Event("vessel:resource-changed"))
    onSelect(project)
  }
  const requestActivate = (project: Project) => requestSwitch(project, () => activate(project))

  /** Adds add. */
  const add = async () => {
    try {
      const project = await window.electronAPI.pickDirectory()
      if (!project) return
      const next = projects.some((p) => p.path === project.path) ? projects : [...projects, { name: project.name, path: project.path }]
      await writes.current
      await window.electronAPI.setAppState("project-library", next)
      setProjects(next)
      requestActivate(project)
    } catch (reason) {
      setError(String(reason))
    }
  }
  const visible = projects.slice(0, 3)
  if (!visible.some((p) => p.path === workspace.path)) {
    const current = projects.find((p) => p.path === workspace.path)
    if (current) visible.splice(2, 1, current)
  }
  const overflow = projects.filter((p) => !visible.includes(p))
  const closeProject = (project: Project) => {
    const rest = projects.filter((item) => item.path !== project.path)
    setProjects(rest)
    // Closing the open project moves to its neighbour instead of leaving a stale tab behind.
    if (project.path === workspace.path && rest.length) activate(rest[Math.min(projects.findIndex((item) => item.path === project.path), rest.length - 1)])
    else clearSelectedResourceProject(project.path)
    const meta = readLibraryMeta()
    const pins = (meta.pins || []).filter((item) => item.path !== project.path)
    updateLibraryMeta({ pins, lastPinned: meta.lastPinned?.path === project.path ? pins.at(-1) : meta.lastPinned })
  }
  return (
    <><section
      aria-label="项目资源库"
      className="flex h-full min-h-0 flex-col bg-white dark:bg-[#22272e]"
    >
      <header className="flex items-center gap-1.5 border-b bg-stone-50/70 px-2 py-2 dark:bg-white/[.03]">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden rounded-lg bg-stone-200/60 p-0.5 dark:bg-white/10">
          {visible.map((project) => (
            <ContextMenu key={project.path}>
              <ContextMenuTrigger asChild>
                <div
                  data-project-tab
                  data-active={project.path === workspace.path}
                  className={`group relative flex min-w-0 items-center rounded-md ${project.path === workspace.path ? (visible.length === 1 ? "max-w-[104px] w-[65%] bg-white font-medium text-green-700" : "max-w-[160px] flex-[1.6_1_0%] bg-white font-medium text-green-700") : "max-w-[100px] flex-[1_1_0%] text-stone-500"}`}
                >
                  <button
                    data-title={project.path}
                    className="min-w-0 flex-1 truncate px-2 py-1 text-left text-xs leading-4"
                    onClick={() => requestActivate(project)}
                  >
                    {project.name}
                  </button>
                  {(
                    <button
                      aria-label={`关闭项目 ${project.name}`}
                      className="pointer-events-none absolute right-0.5 rounded bg-transparent px-1 text-stone-500 opacity-0 hover:bg-stone-300/60 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-white/15 dark:hover:text-white group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 focus:pointer-events-auto focus:opacity-100"
                      onClick={() => closeProject(project)}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </ContextMenuTrigger>
              {<ContextMenuContent><ContextMenuItem onSelect={() => closeProject(project)}><X className="size-3.5" />关闭项目</ContextMenuItem></ContextMenuContent>}
            </ContextMenu>
          ))}
        </div>
        {!!overflow.length && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="更多项目"
                className="size-6 p-0 hover:bg-green-600 hover:!text-white active:bg-green-600 active:!text-white data-[state=open]:bg-green-600 data-[state=open]:!text-white"
              >
                <Ellipsis className="!size-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-48 p-1">
              <ScrollArea className="max-h-72 [&_[data-radix-scroll-area-viewport]>div]:!block">
                {overflow.map((project) => (
                  <button
                    key={project.path}
              data-project-tab
              data-active={project.path === workspace.path}
                    data-title={project.path}
                    className="block w-full truncate rounded px-2 py-2 text-left text-xs hover:bg-green-50"
                    onClick={() => requestActivate(project)}
                  >
                    {project.name}
                  </button>
                ))}
              </ScrollArea>
            </PopoverContent>
          </Popover>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="size-6 hover:bg-green-600 hover:!text-white active:bg-green-600 active:!text-white"
          aria-label="添加项目或附件目录"
          disabled={!ready}
          onClick={() => void add()}
        >
          <Plus className="!size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={`size-6 hover:bg-green-600 hover:!text-white active:bg-green-600 active:!text-white ${pinned ? "bg-green-600 !text-white" : ""}`}
          aria-label={pinned ? "取消固定资源库" : "固定资源库"}
          onClick={onPin}
        >
          {pinned ? <HardDrive className="!size-3.5" /> : <HardDriveUpload className="!size-3.5" />}
        </Button>
      </header>
      <div className="flex items-center gap-2.5 border-b px-3 py-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-400"><FolderOpen className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[13px] font-semibold leading-5 text-stone-800">{workspace.name}</h2>
          <p
            className="truncate text-[10px] leading-4 text-stone-400"
            data-title={workspace.path}
          >
            {workspace.path}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-6 shrink-0 hover:bg-green-600 hover:!text-white active:bg-green-600 active:!text-white"
          aria-label="在编辑器中打开项目"
          data-title="打开项目：优先 VS Code，其次 WebStorm"
          disabled={openingEditor}
          onClick={() => {
            setOpeningEditor(true)
            void window.electronAPI.openProjectInEditor(workspace.path)
              .catch((reason) => setError(String(reason).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")))
              .finally(() => setOpeningEditor(false))
          }}
        >
          <ExternalLink className="!size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-6 hover:bg-green-600 hover:!text-white active:bg-green-600 active:!text-white"
          aria-label="刷新资源库"
          onClick={() => setRevision((n) => n + 1)}
        >
          <RefreshCw className="!size-3.5" />
        </Button>
      </div>
      {error && (
        <p
          role="alert"
          className="p-2 text-xs text-red-500"
        >
          {error}
        </p>
      )}
      <ScrollArea
        viewportRef={setViewport} horizontal
        className="min-h-0 flex-1 py-1"
      >
        <GitDecorationScope.Provider value>
          <WorkspaceTree
            key={workspace.path}
            refreshVersion={revision}
            viewport={viewport}
          />
        </GitDecorationScope.Provider>
      </ScrollArea>
      <div className="border-t bg-stone-50/70 px-3 py-1.5 dark:bg-white/[.03] text-[10px] leading-4 text-stone-400">{projects.length} 个项目 / 附件目录</div>
    </section>{confirmation}</>
  )
}
