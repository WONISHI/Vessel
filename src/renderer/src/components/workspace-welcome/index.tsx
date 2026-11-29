import { EntryShell } from "@/components/entry-shell"
import type { HomePageProps, WorkspaceData } from "@/components/workspace-welcome/type"
import { ArrowRight, Eye, FolderCheck, FolderOpen, LayoutGrid, NotebookPen, WifiOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"

/** 保存上一次进入编辑器时所使用工作区的状态 key。 */
const LAST_WORKSPACE_STATE_KEY = "welcome:lastWorkspace"

/** 校验 IPC 或数据库返回的数据是否为完整工作区数据。 */
function isPersistedWorkspaceData(value: unknown): value is WorkspaceData {
  if (!value || typeof value !== "object") return false

  const workspace = value as Partial<WorkspaceData>

  return (
    typeof workspace.id === "number" &&
    typeof workspace.name === "string" &&
    workspace.name.length > 0 &&
    typeof workspace.path === "string" &&
    workspace.path.length > 0 &&
    Array.isArray(workspace.files) &&
    workspace.files.every((file) => file && typeof file === "object" && typeof file.name === "string" && typeof file.path === "string") &&
    typeof workspace.deviceId === "string" &&
    typeof workspace.sessionId === "string" &&
    typeof workspace.firstOpenedAt === "string" &&
    typeof workspace.lastOpenedAt === "string" &&
    typeof workspace.openedAt === "string" &&
    typeof workspace.openCount === "number"
  )
}

/** Renders the home page component. */
export default function HomePage({ onEnter }: HomePageProps) {
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null)
  const [restoring, setRestoring] = useState(true)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")
  const navigate = useNavigate()

  /**
   * 页面首次进入时读取上一次保存的工作区。
   *
   * 这里只恢复页面状态，不新增工作区打开记录，
   * 避免用户尚未进入编辑器时就重复增加打开次数。
   */
  useEffect(() => {
    let disposed = false

    /** Restores workspace. */
    const restoreWorkspace = async () => {
      try {
        const savedWorkspace: unknown = await window.electronAPI.getAppState(LAST_WORKSPACE_STATE_KEY)
        console.log("savedWorkspace", savedWorkspace)

        if (disposed || savedWorkspace === null) return

        if (!isPersistedWorkspaceData(savedWorkspace)) {
          throw new TypeError("上次保存的工作区数据格式不正确")
        }

        setWorkspace(savedWorkspace)
      } catch (error) {
        if (disposed) return

        console.error("恢复上次工作区失败", error)
        setErrorMessage(error instanceof Error ? error.message : "恢复上次工作区失败")
      } finally {
        if (!disposed) {
          setRestoring(false)
        }
      }
    }

    void restoreWorkspace()

    return () => {
      disposed = true
    }
  }, [])

  /** 选择文件夹，并接收数据库保存后的完整工作区信息。 */
  const handleOpenFolder = async () => {
    setLoading(true)
    setErrorMessage("")

    try {
      const data: unknown = await window.electronAPI.openDirectory()

      // 用户取消文件夹选择时，不修改当前工作区。
      if (data === null) return

      if (!isPersistedWorkspaceData(data)) {
        throw new TypeError("主进程返回的工作区数据不完整")
      }

      setWorkspace(data)
    } catch (error) {
      console.error("打开工作区失败", error)
      setErrorMessage(error instanceof Error ? error.message : "打开工作区失败，请重试")
    } finally {
      setLoading(false)
    }
  }

  /**
   * 保存当前工作区并进入编辑器。
   *
   * openDirectory 已经写入工作区打开记录；
   * 此处只保存“上一次进入编辑器的工作区”，用于下次恢复首页状态。
   */
  const handleStart = async () => {
    if (!workspace || saving) return

    setSaving(true)
    setErrorMessage("")

    try {
      // Only the workspace identity is persisted; the scanned file list would add over a megabyte to every database read.
      await window.electronAPI.setAppState(LAST_WORKSPACE_STATE_KEY, { ...workspace, files: [] })

      onEnter?.(workspace)
      navigate("/editor")
    } catch (error) {
      console.error("保存工作区状态失败", error)
      setErrorMessage(error instanceof Error ? error.message : "保存工作区状态失败，请重试")
    } finally {
      setSaving(false)
    }
  }

  const features = [
    { icon: LayoutGrid, text: "无限画布" },
    { icon: WifiOff, text: "离线可用" },
    { icon: Eye, text: "实时预览" }
  ]

  const disabled = restoring || loading || saving

  return (
    <div data-workspace-welcome>
      <EntryShell tagline="本地优先的可视化笔记工作区" chips={features}>
        <h2 className="text-lg font-semibold">打开你的工作区</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">选择一个本地文件夹，笔记和数据会保存在这里，完全属于你自己。</p>

        <div className="mt-6">
          <span className="mb-2 flex items-center gap-1.5 text-xs font-medium text-stone-500"><FolderOpen className="size-3.5" />工作区路径</span>
          <div className="flex gap-2">
            <div className="flex h-10 min-w-0 flex-1 items-center rounded-lg border bg-stone-50 px-3 dark:bg-white/5">
              {workspace ? <span className="truncate text-sm">{workspace.path}</span> : <span className="text-sm text-muted-foreground">{restoring ? "正在读取上次工作区…" : "尚未选择文件夹"}</span>}
            </div>
            <Button type="button" variant="outline" className="h-10 shrink-0 hover:!bg-stone-100 hover:!text-foreground dark:hover:!bg-white/10" onClick={handleOpenFolder} disabled={disabled}>
              <FolderCheck size={15} className="text-green-600" />
              {restoring ? "读取中…" : loading ? "选择中…" : "选择文件夹"}
            </Button>
          </div>
          {workspace && (
            <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="size-1.5 rounded-full bg-green-500" />
              {workspace.files.length > 0 && <>已识别 <b className="font-medium text-foreground">{workspace.files.length}</b> 个支持的文件 · </>}第 <b className="font-medium text-foreground">{workspace.openCount}</b> 次打开
            </p>
          )}
          {errorMessage && <p role="alert" className="mt-3 text-xs text-red-500">{errorMessage}</p>}
        </div>

        <Button type="button" disabled={!workspace || disabled} onClick={handleStart} className="mt-6 h-10 w-full bg-green-600 text-white hover:bg-green-700 disabled:bg-stone-100 disabled:text-stone-400 dark:disabled:bg-white/10">
          <NotebookPen size={15} />
          {saving ? "正在保存…" : "打开编辑器"}
          {!saving && <ArrowRight size={15} />}
        </Button>
        <p className="mt-4 text-center text-[11px] text-muted-foreground">数据保存在本地，无需联网 · 支持 Markdown / 富文本 / 图片</p>
      </EntryShell>
    </div>
  )
}
