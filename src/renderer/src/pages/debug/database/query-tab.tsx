import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Button } from "@/components/ui/button"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable-panels"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { DbQueryResult } from "@vessel/type"
import { LoaderCircle, Play } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { connectionError } from "../connections/error-text"
import { ResultGrid } from "./result-grid"
import { destructiveReason } from "./sql-safety"
import { SqlEditor, type SqlEditorInstance } from "./sql-editor"

export interface QueryTabState {
  sql: string
  database?: string
  result: DbQueryResult | null
  error: string
}

/** SQL editor with a result pane; runs the selection, or the whole script when nothing is selected. */
export function QueryTab({ sessionId, databases, state, onChange }: { sessionId: string; databases: string[]; state: QueryTabState; onChange: (patch: Partial<QueryTabState>) => void }) {
  const editor = useRef<SqlEditorInstance | null>(null)
  const [running, setRunning] = useState(false)
  const [confirm, setConfirm] = useState<{ sql: string; reason: string } | null>(null)
  const runRef = useRef<() => void>(() => {})

  const execute = async (sql: string) => {
    setRunning(true)
    try {
      const result = await window.electronAPI.connections.dbQuery(sessionId, sql, state.database)
      onChange({ result, error: "" })
    } catch (error) {
      onChange({ result: null, error: connectionError(error) })
    } finally {
      setRunning(false)
    }
  }

  const run = () => {
    if (running) return
    const instance = editor.current
    const selection = instance?.getSelection()
    const selected = selection && !selection.isEmpty() ? instance?.getModel()?.getValueInRange(selection) : ""
    const sql = (selected || state.sql).trim()
    if (!sql) return
    const reason = destructiveReason(sql)
    if (reason) setConfirm({ sql, reason })
    else void execute(sql)
  }
  useEffect(() => { runRef.current = run })

  const { result, error } = state
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ConfirmDialog open={!!confirm} onOpenChange={(open) => { if (!open) setConfirm(null) }} title="确认执行危险语句" description={<>{confirm?.reason}<br />确定要执行吗？此操作可能无法撤销。</>} confirmText="继续执行" busy={running} onConfirm={() => { const sql = confirm?.sql; setConfirm(null); if (sql) void execute(sql) }} />
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5">
        <Button size="sm" className="h-7 bg-green-600 text-xs text-white hover:bg-green-700" disabled={running} onClick={run}>
          {running ? <LoaderCircle className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}运行
        </Button>
        <span className="text-[11px] text-muted-foreground">⌘/Ctrl + Enter · 选中部分语句可只运行选中内容</span>
        {databases.length > 1 && (
          <Select value={state.database ?? ""} onValueChange={(value) => { if (value) onChange({ database: value }) }}>
            <SelectTrigger aria-label="当前数据库" className="ml-auto h-7 w-44 text-xs"><SelectValue placeholder="选择数据库" /></SelectTrigger>
            <SelectContent>{databases.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>
      <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
        <ResizablePanel id="sql-editor" defaultSize="45%" minSize="120px">
          <SqlEditor value={state.sql} onChange={(sql) => onChange({ sql })} onRun={() => runRef.current()} onMount={(instance) => { editor.current = instance }} />
        </ResizablePanel>
        <ResizableHandle aria-label="调整结果区高度" />
        <ResizablePanel id="sql-result" minSize="100px" className="flex min-h-0 flex-col">
          <div className="min-h-0 flex-1">
            {error ? <pre role="alert" className="h-full overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-xs text-red-600">{error}</pre> : result && result.columns.length === 0 ? (
              <p className="p-3 text-xs text-green-700 dark:text-green-400">执行成功{result.affectedRows !== undefined ? `，影响 ${result.affectedRows} 行` : ""}</p>
            ) : <ResultGrid columns={result?.columns ?? []} rows={result?.rows ?? []} />}
          </div>
          {result && !error && (
            <div className="shrink-0 border-t px-3 py-1 text-[11px] text-muted-foreground">
              {result.columns.length > 0 ? `${result.rowCount} 行${result.truncated ? "（仅显示前 1000 行）" : ""}` : "无结果集"} · {result.durationMs} ms
            </div>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}
