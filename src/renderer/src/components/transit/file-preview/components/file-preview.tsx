import { TransitImageViewer } from "./transit-image-viewer"
import { useMonacoTheme } from "@/features/editor-appearance/use-monaco-theme"
import { registerMonacoTheme } from "@/components/core/canvas/variants/code/theme"
import { codeLanguage } from "@/components/core/canvas/variants/code/language"
import MarkdownCanvas from "@/components/core/canvas/variants/markdown"
import "@/components/core/canvas/variants/code/monaco"
import { PdfDocument } from "@/components/core/canvas/variants/pdf"
import { OfficePreview } from "@/components/transit/file-preview/components/office-preview"
import type { TransitItem } from "@/components/transit/state"
import Editor from "@monaco-editor/react"
import type { TransitFile } from "@vessel/type"
import { useEffect, useState } from "react"

/** Renders the file preview component. */
export function FilePreview({ item, onLoaded, imageDetailsHidden, onImageDetailsHiddenChange }: { item: TransitItem; onLoaded?: (file: TransitFile) => void; imageDetailsHidden?: boolean; onImageDetailsHiddenChange?: (hidden: boolean) => void }) {
  const editorTheme = useMonacoTheme()
  const [file, setFile] = useState<TransitFile>()
  const [error, setError] = useState("")
  useEffect(() => {
    let alive = true
    void window.electronAPI.readTransitFile(item.root!, item.content).then(
      (data) => {
        if (alive) setFile(data)
      },
      (error) => {
        if (alive) setError(String(error))
      }
    )
    return () => {
      alive = false
    }
  }, [item.root, item.content])
  useEffect(() => { if (file) onLoaded?.(file) }, [file, onLoaded])
  if (error)
    return (
      <p
        role="alert"
        className="p-5 text-sm text-red-600"
      >
        无法预览：{error}
      </p>
    )
  if (!file) return <p className="p-5 text-sm text-stone-400">正在读取文件…</p>
  if (file.kind === "pdf")
    return (
      <PdfDocument
        bytes={file.bytes}
        name={file.name}
        viewStateKey={`transit:${item.root}:${item.content}`}
      />
    )
  if (file.kind === "office")
    return (
      <div className="transit-file-canvas min-h-0 flex-1">
        <OfficePreview file={file} />
      </div>
    )
  if (file.kind === "markdown")
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden [&_.vditor-reset]:!opacity-100 [&_.vditor-reset]:!cursor-text">
        <MarkdownCanvas activeFilePath={item.content} workspacePath={item.root!} showOutline={false} showBreadcrumb={false} showStats={false} />
      </div>
    )
  if (file.kind === "image") return <TransitImageViewer src={file.content} name={item.title} detailsHidden={imageDetailsHidden} onDetailsHiddenChange={onImageDetailsHiddenChange} />
  return (
    <div className="transit-file-canvas relative min-h-0 min-w-0 flex-1 overflow-hidden" style={{ flexBasis: 0 }}>
      <Editor
        wrapperProps={{ style: { position: "absolute", inset: 0, display: "flex", width: "100%", height: "100%" } }}
        theme={editorTheme}
        beforeMount={registerMonacoTheme}
        height="100%"
        language={codeLanguage(item.content) || "plaintext"}
        value={file.content}
        options={{ readOnly: true, domReadOnly: true, automaticLayout: true, minimap: { enabled: false }, fontSize: 12, scrollBeyondLastLine: false, wordWrap: "on" }}
      />
    </div>
  )
}
