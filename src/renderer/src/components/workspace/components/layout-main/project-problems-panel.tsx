import { openCodeLocation } from "@/components/core/canvas/variants/code/search-bridge"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useWorkspace } from "@/components/workspace/hooks/useWorkspace"
import { useProjectDiagnostics, useProjectDiagnosticSnapshot } from "@/features/project-diagnostics/context"
import { AlertCircle, AlertTriangle, Info, LoaderCircle, ScanSearch, X } from "lucide-react"

export function ProjectProblemsPanel({ onClose }: { onClose: () => void }) {
  const { workspace, openWorkspaceFile } = useWorkspace()
  const store = useProjectDiagnostics()
  const { files, errors, scanning, scanned, configurationErrors, scanError } = useProjectDiagnosticSnapshot()
  const visibleFiles = [...files.values()].sort((a, b) => a.path.localeCompare(b.path))
  const rootPrefix = workspace.path.replace(/\\/g, "/").replace(/\/$/, "") + "/"

  return (
    <section aria-label="项目问题" aria-busy={scanning} className="flex h-full min-h-0 flex-col bg-background text-xs">
      <header className="flex h-8 shrink-0 items-center gap-2 border-b px-3">
        <h2 className="font-semibold">问题</h2>
        <span className="tabular-nums text-muted-foreground" role="status">{errors} 个错误</span>
        <Button type="button" variant="ghost" className="ml-auto h-6 gap-1 px-2 text-xs" disabled={scanning || !store} onClick={() => void store?.scan()}>
          {scanning ? <LoaderCircle className="!size-3.5 animate-spin" /> : <ScanSearch className="!size-3.5" />}
          {scanning ? "正在检查…" : "检查项目"}
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-6" aria-label="关闭问题面板" onClick={onClose}><X className="!size-3.5" /></Button>
      </header>
      <ScrollArea className="min-h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block">
        {scanError && <p role="alert" className="px-3 py-2 text-red-600 dark:text-red-400">项目检查失败：{scanError}</p>}
        {configurationErrors.map(error => <p key={error} className="break-words px-3 py-2 text-amber-700 dark:text-amber-400">{error}</p>)}
        {!visibleFiles.length && !configurationErrors.length && !scanError && (
          <p className="p-3 text-muted-foreground">{scanning ? "正在读取项目配置和源码…" : scanned ? "项目检查未发现问题" : "点击检查项目，查看尚未打开的文件中的问题。"}</p>
        )}
        {visibleFiles.map(({ path, diagnostics }) => {
          const normalized = path.replace(/\\/g, "/")
          const label = normalized.toLowerCase().startsWith(rootPrefix.toLowerCase()) ? normalized.slice(rootPrefix.length) : normalized
          return (
            <div key={path} className="border-b border-border/60 px-2 py-1">
              <h3 title={path} className="truncate px-1 py-1 font-medium">{label} <span className="text-muted-foreground">{diagnostics.length}</span></h3>
              {diagnostics.map((diagnostic, index) => {
                const StatusIcon = diagnostic.severity === "error" ? AlertCircle : diagnostic.severity === "warning" ? AlertTriangle : Info
                const color = diagnostic.severity === "error" ? "text-red-600 dark:text-red-400" : diagnostic.severity === "warning" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                return (
                  <button
                    type="button"
                    key={index}
                    className="flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-muted focus-visible:bg-muted"
                    onClick={() => openCodeLocation(openWorkspaceFile, path, { lineNumber: diagnostic.startLineNumber, column: diagnostic.startColumn })}
                  >
                    <StatusIcon aria-hidden className={`mt-0.5 size-3.5 shrink-0 ${color}`} />
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{diagnostic.message}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">TS{diagnostic.code} · {diagnostic.startLineNumber}:{diagnostic.startColumn}</span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </ScrollArea>
    </section>
  )
}
