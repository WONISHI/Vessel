import { canOpenInDefaultBrowser } from "../../../../../../../shared/browser-preview"
import { useDirectoryTreeLayout } from "@/features/directory-tree/state"
import { fileTreeRowStyle } from "./tree-layout"
import { FileThemeIcon } from "@/features/file-icons"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { fileEntryOptions } from "@/components/workspace/components/layout-aside/layout-workspace-sidebar/create-entry/components/file-entry-options"
import { addTransitFile } from "@/components/transit/state"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from "@/components/ui/context-menu"
import { useWorkspace } from "@/components/workspace/hooks/useWorkspace"
import type { WorkspaceNode } from "@/components/workspace/types/workspace"
import { useRouter } from "@vessel/react-router"
import { localFileURL } from "@vessel/utils"
import { Columns2, ArrowLeft, ArrowRight, ExternalLink, Code, Copy, ClipboardPaste, FileDown, File, FilePlus2, FolderOpen, FolderPlus, Globe, Send, Pencil, Pin, Paperclip, Search, Trash2, Images, SquareTerminal } from "lucide-react"
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"

const PdfExportDialog = lazyWithRetry(() => import("@/components/pdf-export/pdf-export-dialog"))

/** 普通文件右键菜单，成功后更新标签与目录缓存。删除使用系统废纸篓。 */
export function FileActions({
  node,
  selectedNodes,
  children,
  onChanged,
  onCreate,
  onSearchDirectory,
  onRenamingChange
}: {
  node: WorkspaceNode
  selectedNodes?: WorkspaceNode[]
  children: ReactNode
  onChanged: () => void
  onCreate?: (kind: "file" | "directory", extension?: string) => void
  onSearchDirectory?: (path: string) => void
  onRenamingChange?: (renaming: boolean) => void
}) {
  const layout = useDirectoryTreeLayout()
  const { workspace, renameWorkspaceTab, closeWorkspaceFiles, openFiles, openWorkspaceFile } = useWorkspace()
  const targets = selectedNodes?.some((item) => item.path === node.path) ? selectedNodes : [node]
  const multiple = targets.length > 1
  const router = useRouter()
  const [pdfExportOpen, setPdfExportOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [hasClipboardFiles, setHasClipboardFiles] = useState(false)
  useEffect(() => {
    if (!menuOpen || multiple) return
    let active = true
    void window.electronAPI.readClipboardFiles().then((paths) => {
      if (active) setHasClipboardFiles(paths.length > 0)
    }).catch(() => { if (active) setHasClipboardFiles(false) })
    return () => { active = false }
  }, [menuOpen, multiple])
  const [attachmentsEnabled, setAttachmentsEnabled] = useState(false)
  const imageFile = node.type !== "directory" && /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(node.name)
  useEffect(() => {
    if (!menuOpen || !imageFile) return
    let active = true
    void window.electronAPI.getSettings().then((settings) => {
      if (active) setAttachmentsEnabled(settings.attachmentLibraryEnabled === true)
    }).catch(() => {})
    return () => { active = false }
  }, [menuOpen, imageFile])
  const inputRef = useRef<HTMLInputElement | null>(null)

  const selectName = useCallback((input: HTMLInputElement) => {
    const extensionStart = input.value.lastIndexOf(".")
    const end = node.type === "file" && extensionStart > 0 ? extensionStart : input.value.length
    input.setSelectionRange(0, end)
  }, [node.type])

  /** Focuses input. */
  const focusInput = useCallback((input: HTMLInputElement | null) => {
    inputRef.current = input
    if (input) {
      input.focus({ preventScroll: true })
      selectName(input)
    }
  }, [selectName])
  const submitting = useRef(false)
  const cancelled = useRef(false)
  const [confirmRename, setConfirmRename] = useState(false)
  const validating = useRef(false)
  const [renaming, setRenamingState] = useState(false)
  useEffect(() => {
    if (!renaming) return
    const el = inputRef.current
    if (el) {
      el.focus({ preventScroll: true })
      selectName(el)
    }
    const raf = requestAnimationFrame(() => {
      const el2 = inputRef.current
      if (el2) {
        el2.focus({ preventScroll: true })
        selectName(el2)
      }
    })
    const timer = setTimeout(() => {
      const el3 = inputRef.current
      if (el3) {
        el3.focus({ preventScroll: true })
        selectName(el3)
      }
    }, 50)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [renaming, selectName])

  /** Sets renaming. */
  const setRenaming = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setRenamingState((prev) => {
        const next = typeof value === "function" ? value(prev) : value
        onRenamingChange?.(next)
        return next
      })
    },
    [onRenamingChange]
  )

  /** Requests rename. */
  const requestRename = async () => {
    if (submitting.current || cancelled.current || validating.current || confirmRename) return
    if (name.trim() === node.name) {
      setRenaming(false)
      return
    }
    if (!name.trim()) {
      setRenaming(false)
      return
    }
    validating.current = true
    try {
      const next = name.trim()
      if (/[\\/\0]/.test(next) || next === "." || next === "..") throw new Error("名称无效")
      const siblings = await window.electronAPI.readWorkspaceDirectory(workspace.path, node.path.replace(/[\\/][^\\/]+$/, ""))
      if (siblings.some((item) => item.path !== node.path && item.name.toLocaleLowerCase() === next.toLocaleLowerCase())) throw new Error("目标名称已存在，请使用其他名称")
      setError("")
      setConfirmRename(true)
    } catch (reason) {
      toast.error("重命名失败", {
        id: `workspace-rename-${node.path}`,
        description: reason instanceof Error ? reason.message : String(reason).replace(/^Error:\s*/, "")
      })
    } finally {
      validating.current = false
    }
  }
  const [confirmTrash, setConfirmTrash] = useState<false | "file" | "images">(false)
  const [trashImages, setTrashImages] = useState<string[]>([])
  const [collecting, setCollecting] = useState(false)
  const markdownTargets = targets.filter((item) => item.type !== "directory" && /\.(md|markdown)$/i.test(item.path))

  /** 找出所选 Markdown 引用的本地图片，再打开二次确认。 */
  const prepareTrashWithImages = async () => {
    setError("")
    setCollecting(true)
    try {
      const found = new Set<string>()
      for (const item of markdownTargets) (await window.electronAPI.collectMarkdownImages(workspace.path, item.path)).forEach((path) => found.add(path))
      setTrashImages([...found].filter((path) => !targets.some((item) => item.path === path)))
      setConfirmTrash("images")
    } catch (reason) {
      toast.error("查找引用图片失败", { description: String(reason) })
    } finally {
      setCollecting(false)
    }
  }
  const [name, setName] = useState(node.name)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  /** Performs the mutate operation. */
  const mutate = async (next?: string, images: string[] = []) => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError("")
    try {
      const operations = next !== undefined ? [node] : targets.filter((item) => !targets.some((parent) => parent !== item && parent.type === "directory" && item.path.startsWith(parent.path + (parent.path.includes("\\") ? "\\" : "/"))))
      for (const target of operations) {
        const path = await window.electronAPI.mutateWorkspaceFile(workspace.path, target.path, next)
        const affected = openFiles.filter((file) => file.path === target.path || (target.type === "directory" && file.path.startsWith(target.path + (target.path.includes("\\") ? "\\" : "/"))))
        if (next !== undefined) affected.forEach((file) => renameWorkspaceTab(file.path, path + file.path.slice(target.path.length), file.path === target.path ? next : file.name))
        else closeWorkspaceFiles(affected.map((file) => file.path))
      }
      if (next === undefined && confirmTrash === "images") {
        let removed = 0
        const failed: string[] = []
        for (const image of images) {
          try {
            await window.electronAPI.mutateWorkspaceFile(workspace.path, image)
            closeWorkspaceFiles([image])
            removed += 1
          } catch {
            failed.push(image)
          }
        }
        if (failed.length) toast.warning(`已移到废纸篓，${removed} 张图片已删除，${failed.length} 张删除失败`)
        else toast.success(removed ? `已移到废纸篓，并清理了 ${removed} 张引用图片` : "已移到废纸篓，没有找到可清理的引用图片")
      } else if (next === undefined) toast.success("已移到废纸篓，引用图片已保留")
      setRenaming(false)
      setConfirmTrash(false)
      setConfirmRename(false)
      onChanged()
      setMenuOpen(false)
    } catch (reason) {
      setError(String(reason))
    } finally {
      onChanged()
      submitting.current = false
      setBusy(false)
    }
  }
  return (
    <>
      <ContextMenu onOpenChange={(open) => { setHasClipboardFiles(false); setMenuOpen(open) }}>
        <ContextMenuTrigger asChild>
          <div
            data-file-context-open={menuOpen}
            className={`w-full min-w-0 rounded-[2px] ${menuOpen ? "[&>button]:!bg-[#f0efed]" : ""}`}
            onContextMenu={() => {
              setError("")
              setName(node.name)
            }}
          >
            {renaming ? (
              <form
                draggable={false}
                onDragStart={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                }}
                className="flex min-w-0 items-center rounded-[2px] bg-stone-50"
                style={fileTreeRowStyle(layout, true)}
                onClick={(event) => event.stopPropagation()}
                onSubmit={(event) => {
                  event.preventDefault()
                  requestRename()
                }}
              >
                <FileThemeIcon name={node.path} directory={node.type === "directory"} className="!size-[var(--tree-icon-size)] shrink-0 object-contain" fallback={node.type === "directory" ? <FolderOpen className="!size-[var(--tree-icon-size)] shrink-0 text-amber-600" /> : <File className="!size-[var(--tree-icon-size)] shrink-0 text-violet-500" />} />
                <div style={{ height: layout.rowHeight - 2 }} className="flex min-w-0 flex-1 items-center rounded-[2px] border border-green-600 bg-white px-0.5">
                  <input
                    autoFocus
                    ref={focusInput}
                    draggable={false}
                    onDragStart={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                    }}
                    onBlur={() => {
                      if (renaming) requestRename()
                    }}
                    aria-label="文件新名称"
                    value={name}
                    disabled={busy}
                    onFocus={(event) => selectName(event.currentTarget)}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.preventDefault()
                        cancelled.current = true
                        setRenaming(false)
                      }
                    }}
                    style={{ height: layout.rowHeight - 4, fontSize: layout.fontSize }}
                    className="min-w-0 flex-1 bg-transparent p-0 outline-none"
                  />
                </div>
              </form>
            ) : (
              children
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="workspace-file-context-menu w-48"
        >
          {multiple && <><div className="px-2 py-1.5 text-xs text-muted-foreground">已选中 {targets.length} 项</div><ContextMenuSeparator /></>}
          {!multiple && node.type !== "directory" && /\.(html?|xhtml)$/i.test(node.name) && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <FolderOpen />
                打开方式
              </ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuItem onSelect={() => openWorkspaceFile(node)}>
                  <Code />
                  文本编辑器（默认）
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={() => {
                    sessionStorage.setItem("vessel-browser-pending-url", localFileURL(node.path))
                    window.dispatchEvent(new Event("vessel-browser-open-url"))
                    void router.push({ path: "/browser", state: { vesselFilePreview: true } })
                  }}
                >
                  <Globe />
                  解析编辑器
                </ContextMenuItem>
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {!multiple && node.type !== "directory" && canOpenInDefaultBrowser(node.name) && (
            <ContextMenuItem onSelect={() => {
              void window.electronAPI.openExternal(localFileURL(node.path)).catch((error) => toast.error(String(error)))
            }}><Globe />在默认浏览器中打开</ContextMenuItem>
          )}
          {!multiple && node.type === "file" && (
            <ContextMenuItem disabled={busy} onSelect={() => {
              setBusy(true)
              void window.electronAPI.openProjectInEditor(workspace.path, node.path)
                .catch((reason) => toast.error(String(reason)))
                .finally(() => setBusy(false))
            }}>
              <ExternalLink />在编辑器中打开
            </ContextMenuItem>
          )}
          {!multiple && (
            <ContextMenuItem onSelect={() => {
              const split = Math.max(node.path.lastIndexOf("/"), node.path.lastIndexOf("\\"))
              const directory = node.type === "directory" ? node.path : node.path.slice(0, split) || workspace.path
              window.dispatchEvent(new CustomEvent("vessel:open-workspace-console", { detail: { root: workspace.path, directory } }))
            }}><SquareTerminal />在集成终端中打开</ContextMenuItem>
          )}
          {!multiple && node.type === "directory" && (
            <>
              <ContextMenuSub>
                <ContextMenuSubTrigger><FilePlus2 />新建文件</ContextMenuSubTrigger>
                <ContextMenuSubContent className="workspace-file-context-menu w-52">
                  {fileEntryOptions.map(({ extension, label, icon: Icon }) => (
                    <ContextMenuItem key={extension} data-title={label} data-title-side="right" onSelect={() => onCreate?.("file", extension)}>
                      <Icon /><span className="min-w-0 truncate">{label}</span>
                    </ContextMenuItem>
                  ))}
                </ContextMenuSubContent>
              </ContextMenuSub>
              <ContextMenuItem onSelect={() => onCreate?.("directory")}><FolderPlus />新建文件夹</ContextMenuItem>
            </>
          )}
          {!multiple && node.type === "directory" && onSearchDirectory && (
            <ContextMenuItem onSelect={() => onSearchDirectory(node.path)}>
              <Search />
              在文件夹中搜索
            </ContextMenuItem>
          )}
          <ContextMenuItem
            disabled={busy}
            onSelect={() => {
              setBusy(true)
              void window.electronAPI.copyWorkspaceFiles(workspace.path, targets.map((item) => item.path))
                .catch((error) => toast.error(String(error)))
                .finally(() => setBusy(false))
            }}
          >
            <Copy />
            复制
          </ContextMenuItem>
          {!multiple && hasClipboardFiles && (
            <ContextMenuItem
              disabled={busy}
              onSelect={() => {
                const destination = node.type === "directory" ? node.path : node.path.replace(/[\\/][^\\/]+$/, "")
                setBusy(true)
                void window.electronAPI
                  .pasteWorkspaceFiles(workspace.path, destination)
                  .then(() => {
                    onChanged()
                  })
                  .catch((error) => toast.error(String(error)))
                  .finally(() => setBusy(false))
              }}
            >
              <ClipboardPaste />
              粘贴
            </ContextMenuItem>
          )}
          {[
            {
              label: "复制文件名",
              Icon: Copy,

              /** Runs run. */
              run: () => navigator.clipboard.writeText(targets.map((item) => item.name).join("\n"))
            },
            {
              label: "复制路径",
              Icon: Copy,

              /** Runs run. */
              run: () => navigator.clipboard.writeText(targets.map((item) => item.path).join("\n"))
            },
            {
              label: "在资源管理器中显示",
              Icon: FolderOpen,

              /** Runs run. */
              run: () => window.electronAPI.revealWorkspaceFile(workspace.path, node.path)
            }
          ].filter((item) => !multiple || item.label !== "在资源管理器中显示").map(({ label, Icon, run }) => (
            <ContextMenuItem
              key={label}
              onSelect={() => {
                void run().catch((reason) => setError(String(reason)))
              }}
            >
              <Icon />
              {label}
            </ContextMenuItem>
          ))}
          {!multiple && node.type === "file" && /\.(md|markdown)$/i.test(node.name) && !/\.excalidraw\.md$/i.test(node.name) && (
            <ContextMenuItem disabled={busy} onSelect={() => setPdfExportOpen(true)}><FileDown />导出 PDF…</ContextMenuItem>
          )}
          {!multiple && node.type === "file" && (
            <ContextMenuSub>
              <ContextMenuSubTrigger><Columns2 />拆分</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {(["left", "right"] as const).map((side) => (
                  <ContextMenuItem key={side} onSelect={() => {
                    void Promise.resolve(openWorkspaceFile(node)).then(() => {
                      window.dispatchEvent(new CustomEvent("vessel:split-document", { detail: { root: workspace.path, path: node.path, side } }))
                    }).catch((error) => toast.error(String(error)))
                  }}>
                    {side === "left" ? <ArrowLeft /> : <ArrowRight />}
                    {side === "left" ? "向左拆分" : "向右拆分"}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {!multiple && node.type !== "directory" && (
            <ContextMenuItem
              disabled={busy}
              onSelect={() => {
                setBusy(true)
                void window.electronAPI.shareFilesToWechat(workspace.path, [node.path])
                  .then(({ opened }) => toast.success(opened ? "文件已复制，请在微信中选择联系人后粘贴发送" : "文件已复制，请手动打开微信并粘贴发送"))
                  .catch((reason) => setError(String(reason)))
                  .finally(() => setBusy(false))
              }}
            >
              <Send />发送文件到微信…
            </ContextMenuItem>
          )}
          {targets.every((item) => item.type !== "directory") && (
            <ContextMenuItem
              onSelect={() => {
                try {
                  targets.forEach((item) => addTransitFile(workspace.path, item.path, item.name))
                } catch (reason) {
                  setError(String(reason))
                }
              }}
            >
              <Pin />
              加入中转站
            </ContextMenuItem>
          )}
          {!multiple && imageFile && attachmentsEnabled && (
            <ContextMenuItem disabled={busy} onSelect={async () => {
              setBusy(true)
              try {
                const target = await window.electronAPI.moveImageToAttachments(workspace.path, node.path)
                if (target !== node.path && openFiles.some((file) => file.path === node.path)) {
                  renameWorkspaceTab(node.path, target, node.name)
                }
                onChanged()
                toast.success("图片已添加到附件库")
              } catch (error) {
                toast.error(String(error))
              } finally {
                setBusy(false)
              }
            }}><Paperclip />添加到附件库</ContextMenuItem>
          )}
          {!multiple && <ContextMenuItem
            disabled={busy}
            onSelect={() => {
              cancelled.current = false
              setRenaming(true)
            }}
          >
            <Pencil />
            重命名
          </ContextMenuItem>}
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={busy || collecting} data-menu-danger className="text-red-600">
              <Trash2 />
              移到废纸篓
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="workspace-file-context-menu">
              <ContextMenuItem
                disabled={busy}
                data-menu-danger
                className="text-red-600"
                onSelect={() => {
                  setError("")
                  setConfirmTrash("file")
                }}
              >
                <Trash2 />
                仅删除文件（保留图片）
              </ContextMenuItem>
              <ContextMenuItem
                disabled={busy || collecting || markdownTargets.length === 0}
                data-menu-danger
                className="text-red-600"
                onSelect={() => void prepareTrashWithImages()}
              >
                <Images />
                删除文件及引用图片
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        </ContextMenuContent>
      </ContextMenu>
      {pdfExportOpen && <Suspense fallback={null}><PdfExportDialog path={node.path} root={workspace.path} onClose={() => setPdfExportOpen(false)} /></Suspense>}
      <ConfirmDialog
        tone="primary"
        open={confirmRename}
        onOpenChange={(open) => {
          setConfirmRename(open)
          if (!open && !busy) setRenaming(false)
        }}
        title="确认重命名？"
        description={`将“${node.name}”重命名为“${name.trim()}”？`}
        confirmText="确认重命名"
        busy={busy}
        error={error}
        onConfirm={() => void mutate(name.trim())}
      />
      <ConfirmDialog
        open={confirmTrash !== false}
        onOpenChange={(open) => { if (!open) setConfirmTrash(false) }}
        title={confirmTrash === "images" ? "删除文件及引用图片？" : "移到废纸篓？"}
        description={
          <>
            {multiple ? `确定将选中的 ${targets.length} 项及文件夹内全部内容移到系统废纸篓吗？` : `确定将“${node.name}”${node.type === "directory" ? "及其全部内容" : ""}移到系统废纸篓吗？`}
            {confirmTrash === "images" ? (trashImages.length ? `同时会删除文档中引用的 ${trashImages.length} 张本地图片，其他文档若也引用这些图片将无法显示。` : "文档中没有找到可删除的本地图片，只会删除文件。") : "文档中引用的图片会保留。"}
            之后可在废纸篓中恢复。
          </>
        }
        confirmText={busy ? "正在移动…" : confirmTrash === "images" && trashImages.length ? `删除文件和 ${trashImages.length} 张图片` : "确认移到废纸篓"}
        busy={busy}
        error={error ? `移动失败：${error}` : undefined}
        onConfirm={() => void mutate(undefined, confirmTrash === "images" ? trashImages : [])}
      />
    </>
  )
}
