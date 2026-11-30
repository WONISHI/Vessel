import { ImageEditorSheet } from "@/components/image-preview/editor-sheet"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog"
import { addTransitFile } from "@/components/transit/state"
import { useActivityBarCollapsed } from "@/features/activity-bar/collapse"
import { artwork, ImageProps, normalizeSvg } from "@/components/ui/image/components/image-shared"
import { Resizable } from "@/components/ui/resizable"
import { cn } from "@/lib/utils"
import { ImageDown, RotateCw, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { useCtrlWheelZoom } from "@/hooks/use-ctrl-wheel-zoom"
import { LightboxImage } from "./lightbox-image"

/** Renders the image content component. */
/** Turn any displayable image source into a data URL so the main process can put the original bytes on the clipboard. */
async function imageDataUrl(source: string, image?: HTMLImageElement | null): Promise<string> {
  if (source.startsWith("data:")) return source
  try {
    const blob = await (await fetch(source)).blob()
    if (!blob.type.startsWith("image/")) throw new Error("不是图片")
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  } catch (error) {
    // Fall back to the rendered pixels when the source cannot be fetched directly.
    if (!image?.naturalWidth) throw error
    const canvas = document.createElement("canvas")
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
    canvas.getContext("2d")!.drawImage(image, 0, 0)
    return canvas.toDataURL("image/png")
  }
}

export function ImageContent({
  onZoomIn,
  onZoomOut,
  onToggleDetails,
  detailsHidden,
  controlledWidth,
  remote = false,
  src,
  sourceAddress,
  srcSet,
  alt = "",
  width = 480,
  defaultWidthPercent,
  resizable = true,
  className,
  onError,
  onLoad,
  onResizeEnd,
  loadSource,
  onFocusAbove,
  onFocusBelow,
  onViewLink,
  onLocateFile,
  onAddToTransit,
  onCopyReference,
  onDelete,
  onDeleteFile,
  onDownloadLocal,
  sourceKey: _sourceKey,
  placeholderRatio = "4x3",
  loading,
  ...props
}: ImageProps) {
  const host = useRef<HTMLSpanElement>(null)
  const [intersecting, setVisible] = useState(false)
  const visible = loading === "eager" || intersecting
  const [resolved, setResolved] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [zoomed, setZoomed] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [tool, setTool] = useState<string | null>(null)
  const activityBarCollapsed = useActivityBarCollapsed()
  const previewInset = zoomed && !activityBarCollapsed && document.querySelector('nav[aria-label="工作台活动栏"]') ? 52 : 0
  useCtrlWheelZoom(host, (direction) => {
    if (direction > 0) onZoomIn?.()
    else onZoomOut?.()
  }, loaded && !failed && !!(onZoomIn || onZoomOut))
  useEffect(() => {
    if (loading === "eager") return
    if (!host.current) return
    let active = true
    if (typeof IntersectionObserver === "undefined") {
      queueMicrotask(() => {
        if (active) setVisible(true)
      })
      return () => {
        active = false
      }
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: "0px", threshold: 0 }
    )
    observer.observe(host.current)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [loading])
  useEffect(() => {
    if (!visible) return
    let active = true
    Promise.resolve()
      .then(() => (loadSource ? loadSource() : src))
      .then((value) => {
        if (active) {
          setResolved(normalizeSvg(value))
          if (loadSource && !value) setFailed(true)
        }
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [visible, src, loadSource])
  const phase = failed ? "error" : !visible || (!src && !srcSet && !loadSource) ? "placeholder" : "loading"
  const content = (
    <span
      ref={host}
      className="relative block w-full"
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation()
        if (loaded) setZoomed(true)
      }}
      aria-busy={phase === "loading" && !loaded}
    >
      {remote && (
        <span
          data-title="远程图片"
          className="pointer-events-none absolute left-2 top-2 z-10 rounded bg-white/90 p-1 text-stone-500 shadow-sm"
        >
          <ImageDown className="size-4" />
        </span>
      )}
      {!loaded && (
        <img
          src={artwork[placeholderRatio][phase]}
          alt={phase === "error" ? "图片不存在或无法读取" : phase === "loading" ? "正在加载图片" : "图片占位图"}
          className="block h-auto w-full rounded-md"
        />
      )}
      {visible && !failed && (resolved || srcSet) && (
        <img
          {...props}
          src={resolved}
          srcSet={srcSet}
          alt={alt}
          decoding="async"
          className={cn("block h-auto w-full rounded-md object-contain", !loaded && "absolute inset-0 opacity-0", className)}
          onLoad={(event) => {
            setLoaded(true)
            onLoad?.(event)
          }}
          onError={(event) => {
            setFailed(true)
            setLoaded(false)
            onError?.(event)
          }}
          onDoubleClick={(event) => {
            event.stopPropagation()
            if (loaded) setZoomed(true)
            props.onDoubleClick?.(event)
          }}
        />
      )}
    </span>
  )
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <span className="block">
            {resizable ? (
              <Resizable
                controlledWidth={controlledWidth}
                defaultWidth={width}
                defaultWidthPercent={defaultWidthPercent}
                onResizeEnd={onResizeEnd}
                zoomOnCtrlWheel={loaded && !failed && !onZoomIn && !onZoomOut}
              >
                {content}
              </Resizable>
            ) : (
              content
            )}
          </span>
        </ContextMenuTrigger>
        <ContextMenuContent
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="z-[260]"
        >
          {(onZoomIn || onZoomOut) && <ContextMenuSub>
            <ContextMenuSubTrigger>缩放</ContextMenuSubTrigger>
            <ContextMenuSubContent className="z-[260]">
              <ContextMenuItem disabled={!loaded || failed || !onZoomIn} onSelect={onZoomIn}>放大</ContextMenuItem>
              <ContextMenuItem disabled={!loaded || failed || !onZoomOut} onSelect={onZoomOut}>缩小</ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>}
          {onToggleDetails && <ContextMenuItem onSelect={onToggleDetails}>{detailsHidden ? "显示详细信息" : "隐藏详细信息"}</ContextMenuItem>}
          <ContextMenuSub>
            <ContextMenuSubTrigger>复制</ContextMenuSubTrigger>
            <ContextMenuSubContent className="z-[260]">
              <ContextMenuItem
                disabled={!onCopyReference && !(sourceAddress || src)}
                onSelect={() => {
                  if (onCopyReference) { onCopyReference(); return }
                  const address = sourceAddress || src
                  if (address) void navigator.clipboard.writeText(address)
                    .then(() => toast.success("已复制图片引用"))
                    .catch((error) => toast.error(String(error)))
                }}
              >
                复制图片引用
              </ContextMenuItem>
              <ContextMenuItem
                disabled={!loaded || !resolved || failed}
                onSelect={() => {
                  void imageDataUrl(resolved!, host.current?.querySelector<HTMLImageElement>("img:last-of-type"))
                    .then((data) => window.electronAPI.copyImage(data))
                    .then(() => toast.success("已复制图片，可直接粘贴"))
                    .catch((error) => toast.error("复制图片失败", { description: String(error) }))
                }}
              >
                复制图片
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuItem
            disabled={!onAddToTransit && (!loaded || !resolved || failed)}
            onSelect={() => {
              void (async () => {
                if (onAddToTransit) await onAddToTransit()
                else {
                  const data = await imageDataUrl(resolved!, host.current?.querySelector<HTMLImageElement>("img:last-of-type"))
                  const file = await window.electronAPI.importTransitImage(data, alt)
                  addTransitFile(file.root, file.path, file.title)
                }
                toast.success("已添加到中转站")
              })().catch((error) => toast.error("添加到中转站失败", { description: String(error) }))
            }}
          >添加到中转站</ContextMenuItem>
          <ContextMenuItem
            disabled={!onDownloadLocal || downloading}
            onSelect={() => {
              if (!onDownloadLocal) return
              setDownloading(true)
              void onDownloadLocal()
                .catch((error) => toast.error(String(error)))
                .finally(() => setDownloading(false))
            }}
          >
            {downloading ? "正在下载…" : "下载并且替换本地图片"}
          </ContextMenuItem>
          {(onFocusAbove || onFocusBelow) && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>聚焦</ContextMenuSubTrigger>
              <ContextMenuSubContent className="z-[260]">
                <ContextMenuItem
                  disabled={!onFocusAbove}
                  onSelect={() => requestAnimationFrame(onFocusAbove!)}
                >
                  在上方聚焦
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={!onFocusBelow}
                  onSelect={() => requestAnimationFrame(onFocusBelow!)}
                >
                  在下方聚焦
                </ContextMenuItem>
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={!loaded || !resolved || failed}>图片编辑</ContextMenuSubTrigger>
            <ContextMenuSubContent className="z-[260]">
              {[
                ["crop", "截图"],
                ["ocr", "OCR 识别"],
                ["annotate", "标注"],
                ["convert", "格式转换"],
                ["compress", "压缩"],
                ["watermark", "加水印"],
                ["color", "取主色调"]
              ].map(([id, title]) => (
                <ContextMenuItem
                  key={id}
                  disabled={!loaded || !resolved || failed}
                  onSelect={() => setTool(id)}
                >
                  {title}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuItem disabled={!onLocateFile} onSelect={() => {
            if (onLocateFile) void onLocateFile().catch((error) => toast.error(String(error)))
          }}>
            查找文件位置
          </ContextMenuItem>
          {(onViewLink || src || resolved) && (
            <ContextMenuItem
              onSelect={() => {
                if (onViewLink) onViewLink()
                else if (src || resolved) {
                  void navigator.clipboard.writeText(src || resolved || "")
                  toast.success("已复制图片链接")
                }
              }}
            >
              查看图片链接
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuSub>
                <ContextMenuSubTrigger className="text-red-600">删除</ContextMenuSubTrigger>
                <ContextMenuSubContent className="z-[260]">
                  <ContextMenuItem disabled={!onDeleteFile} className="text-red-600" onSelect={() => {
                    if (onDeleteFile) void onDeleteFile().catch((error) => toast.error(String(error)))
                  }}>物理删除</ContextMenuItem>
                  <ContextMenuItem className="text-red-600" onSelect={onDelete}>引用删除</ContextMenuItem>
                </ContextMenuSubContent>
              </ContextMenuSub>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {resolved && tool && (
        <ImageEditorSheet
          open={tool !== null}
          onOpenChange={(open) => {
            if (!open) setTool(null)
          }}
          source={resolved}
          tool={tool || "ocr"}
        />
      )}
      <Dialog
        modal={false}
        open={zoomed && loaded && !failed}
        onOpenChange={setZoomed}
      >
        {zoomed && loaded && !failed && <DialogPortal>
          <div
            data-image-preview-overlay
            aria-hidden="true"
            style={{ left: previewInset }}
            className="fixed inset-y-0 right-0 z-[269] bg-black/[.04] backdrop-blur-[3px]"
          />
        </DialogPortal>}
        <DialogContent
          showCloseButton={false}
          overlayClassName="z-[269]"
          className="z-[270] max-w-[95vw] w-fit max-h-[95vh] p-6"
          style={{ left: `calc(50% + ${previewInset / 2}px)`, maxWidth: `calc(100vw - ${previewInset + 24}px)` }}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <DialogTitle className="sr-only">{alt || "图片预览"}</DialogTitle>
          <div className="flex justify-end gap-2">
            <button
              aria-label="旋转图片"
              onClick={() => setRotation((value) => value + 90)}
            >
              <RotateCw className="size-4" />
            </button>
            <button
              aria-label="关闭图片预览"
              onClick={() => setZoomed(false)}
            >
              <X className="size-4" />
            </button>
          </div>
          <LightboxImage
            rotation={rotation}
            maxWidth={`min(90vw, calc(100vw - ${previewInset + 80}px))`}
            src={resolved}
            srcSet={srcSet}
            alt={alt}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
