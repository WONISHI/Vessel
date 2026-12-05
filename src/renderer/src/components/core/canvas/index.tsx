import { codeLanguage } from "@/components/core/canvas/variants/code/language"
import { gitGraphTabRoot } from "../../../../../shared/git-graph-tab"
import MediaCanvas from "@/components/core/canvas/variants/media/index"
import { EditorLoading } from "@/components/ui/editor-loading"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { Suspense, memo } from "react"
const MarkdownCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/markdown/index"))
const MindmapCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/mindmap"))
const MarkdownTableCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/markdown-table"))
const BaseCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/base"))
const OfficeCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/office/index"))
const CodeCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/code/index"))
const ExcalidrawCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/excalidraw/index"))
const PdfCanvas = lazyWithRetry(() => import("@/components/core/canvas/variants/pdf"))
const GitGraphCanvas = lazyWithRetry(() => import("@/pages/git/components/git-graph-canvas"))

interface EditorTabsProps {
  fileType: string | undefined
  activeFilePath: string
  workspacePath?: string
  revealPosition?: { lineNumber: number; column: number }
  highlightKeyword?: string
  revealLine?: number
}

/** Renders the editor canvas component. */
const EditorCanvas = ({ fileType: rawFileType, activeFilePath, workspacePath, revealPosition, highlightKeyword, revealLine }: EditorTabsProps) => {
  const fileType = rawFileType?.toLowerCase()
  const graphRoot = gitGraphTabRoot(activeFilePath)
  if (graphRoot && graphRoot === workspacePath) return <Suspense fallback={<EditorLoading />}><GitGraphCanvas key={graphRoot} root={graphRoot} /></Suspense>
  const lowerPath = activeFilePath.toLowerCase()
  const packageExtensions = ["dmg", "pkg", "mpkg", "exe", "msi", "msix", "appx", "deb", "rpm", "appimage", "zip", "7z", "rar", "tar", "gz", "bz2", "xz", "tgz", "iso", "blockmap"]
  if (packageExtensions.some(extension => fileType === extension || lowerPath.endsWith(`.${extension}`))) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-stone-500">
        <p>安装包或归档文件不支持代码预览</p>
        <p className="max-w-md break-all text-xs text-stone-400">{activeFilePath}</p>
      </div>
    )
  }
  if (fileType === "markdowntable" || lowerPath.endsWith(".markdowntable")) return <Suspense fallback={<EditorLoading />}><MarkdownTableCanvas key={activeFilePath} activeFilePath={activeFilePath} workspacePath={workspacePath} /></Suspense>
  if (fileType === "mind" || lowerPath.endsWith(".mind")) return (
    <Suspense fallback={<EditorLoading />}>
      <MindmapCanvas key={activeFilePath} activeFilePath={activeFilePath} />
    </Suspense>
  )
  if (fileType === "base" || lowerPath.endsWith(".base"))
    return (
      <Suspense fallback={<EditorLoading />}>
        <BaseCanvas
          key={activeFilePath}
          activeFilePath={activeFilePath}
          workspacePath={workspacePath}
        />
      </Suspense>
    )
  if (lowerPath.endsWith(".excalidraw.md") || lowerPath.endsWith(".excalidraw") || lowerPath.endsWith(".canvas") || fileType === "canvas" || fileType === "excalidraw") {
    return (
      <Suspense fallback={<EditorLoading />}>
        <ExcalidrawCanvas
          key={activeFilePath}
          activeFilePath={activeFilePath}
          workspacePath={workspacePath}
        />
      </Suspense>
    )
  }
  if (["doc", "docx", "docs", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp"].includes(fileType || ""))
    return (
      <Suspense fallback={<EditorLoading kind="office" />}>
        <OfficeCanvas
          key={activeFilePath}
          activeFilePath={activeFilePath}
        />
      </Suspense>
    )
  if (fileType?.toLowerCase() === "pdf")
    return (
      <Suspense fallback={<div>正在加载 PDF…</div>}>
        <PdfCanvas
          key={activeFilePath}
          activeFilePath={activeFilePath}
          workspacePath={workspacePath}
        />
      </Suspense>
    )
  if (fileType === "svg" || lowerPath.endsWith(".svg")) return <MediaCanvas key={activeFilePath} activeFilePath={activeFilePath} />
  if (fileType === "md" || fileType === "markdown") {
    return (
      <Suspense fallback={<EditorLoading />}>
        <MarkdownCanvas
          key={activeFilePath}
          activeFilePath={activeFilePath}
          workspacePath={workspacePath}
          highlightKeyword={highlightKeyword}
          revealLine={revealLine}
        />
      </Suspense>
    )
  } else if (codeLanguage(activeFilePath) || codeLanguage(`file.${fileType}`)) {
    return (
      <Suspense fallback={<EditorLoading />}>
        <CodeCanvas
          key={activeFilePath}
          activeFilePath={activeFilePath}
          workspacePath={workspacePath}
          revealPosition={revealPosition}
          highlightKeyword={highlightKeyword}
        />
      </Suspense>
    )
  } else if (["png", "jpg", "jpeg", "bmp", "gif", "webp", "avif", "svg"].includes(fileType!)) {
    return (
      <MediaCanvas
        key={activeFilePath}
        activeFilePath={activeFilePath}
      />
    )
  }
  return (
    <Suspense fallback={<EditorLoading />}>
      <CodeCanvas
        key={activeFilePath}
        activeFilePath={activeFilePath}
        workspacePath={workspacePath}
        revealPosition={revealPosition}
        highlightKeyword={highlightKeyword}
      />
    </Suspense>
  )
}

export default memo(EditorCanvas)
