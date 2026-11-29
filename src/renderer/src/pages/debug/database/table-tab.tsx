import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/sonner"
import type { DbTablePage, DbTableRef } from "@vessel/type"
import { ChevronLeft, ChevronRight, LoaderCircle, RefreshCw, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { connectionError } from "../connections/error-text"
import { ResultGrid } from "./result-grid"

const PAGE_SIZE = 200

/** Browses a table page by page; rows can be edited inline or deleted by primary key. */
export default function TableTab({ sessionId, tableRef }: { sessionId: string; tableRef: DbTableRef }) {
  const [offset, setOffset] = useState(0)
  const [page, setPage] = useState<DbTablePage | null>(null)
  const [loadedKey, setLoadedKey] = useState("")
  const [error, setError] = useState("")
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [revision, setRevision] = useState(0)

  const key = `${offset}:${revision}`
  const loading = loadedKey !== key

  useEffect(() => {
    let alive = true
    void window.electronAPI.connections.dbTablePage(sessionId, tableRef, PAGE_SIZE, offset).then((value) => {
      if (!alive) return
      setPage(value); setError(""); setSelected(new Set())
    }).catch((reason) => { if (alive) setError(connectionError(reason)) }).finally(() => { if (alive) setLoadedKey(`${offset}:${revision}`) })
    return () => { alive = false }
  }, [sessionId, tableRef, offset, revision])

  const keyIndexes = page ? page.primaryKeys.map((name) => page.columns.findIndex((column) => column.name === name)) : []
  const editable = !!page && page.primaryKeys.length > 0 && keyIndexes.every((index) => index >= 0)
  const keyOf = (row: unknown[]) => keyIndexes.map((index) => row[index])

  const editCell = async (rowIndex: number, columnIndex: number, value: string | null) => {
    if (!page || !editable) return
    const row = page.rows[rowIndex]
    const column = page.columns[columnIndex].name
    if ((row[columnIndex] === null ? null : String(row[columnIndex])) === value) return
    try {
      await window.electronAPI.connections.dbUpdateRow(sessionId, tableRef, page.primaryKeys, keyOf(row), { [column]: value })
      setPage({ ...page, rows: page.rows.map((current, index) => (index === rowIndex ? current.map((cellValue, i) => (i === columnIndex ? value : cellValue)) : current)) })
      toast.success("已保存修改")
    } catch (reason) {
      toast.error(connectionError(reason))
    }
  }

  const remove = async () => {
    if (!page) return
    setDeleting(true)
    try {
      const count = await window.electronAPI.connections.dbDeleteRows(sessionId, tableRef, page.primaryKeys, [...selected].map((index) => keyOf(page.rows[index])))
      toast.success(`已删除 ${count} 行`)
      setConfirming(false)
      setRevision((value) => value + 1)
    } catch (reason) {
      toast.error(connectionError(reason))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="删除所选行" description={`确定从“${tableRef.table}”中永久删除选中的 ${selected.size} 行吗？此操作不可撤销。`} confirmText="删除" busy={deleting} onConfirm={() => void remove()} />
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-xs">
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={loading} onClick={() => setRevision((value) => value + 1)}>{loading ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}刷新</Button>
        <Button size="sm" variant="outline" className="h-7 text-xs text-red-600 hover:text-red-700" disabled={!editable || selected.size === 0} onClick={() => setConfirming(true)}><Trash2 className="size-3.5" />删除{selected.size ? `（${selected.size}）` : ""}</Button>
        {page && !editable && <span className="text-[11px] text-amber-600">该表没有主键，只能浏览；如需修改请使用 SQL</span>}
        {editable && <span className="text-[11px] text-muted-foreground">双击单元格编辑，回车保存</span>}
        <span className="ml-auto flex items-center gap-1 text-muted-foreground">
          {page ? `${offset + 1}–${offset + page.rows.length}` : ""}
          <Button size="icon" variant="ghost" className="size-7" aria-label="上一页" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}><ChevronLeft className="size-4" /></Button>
          <Button size="icon" variant="ghost" className="size-7" aria-label="下一页" disabled={loading || !page?.hasMore} onClick={() => setOffset(offset + PAGE_SIZE)}><ChevronRight className="size-4" /></Button>
        </span>
      </div>
      <div className="min-h-0 flex-1">
        {error ? <pre role="alert" className="h-full overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-xs text-red-600">{error}</pre> : page && (
          <ResultGrid
            columns={page.columns} rows={page.rows} offset={offset} primaryKeys={page.primaryKeys}
            selected={editable ? selected : undefined}
            onToggleRow={editable ? (index) => setSelected((current) => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next }) : undefined}
            onToggleAll={(checked) => setSelected(checked ? new Set(page.rows.map((_, index) => index)) : new Set())}
            onEditCell={editable ? editCell : undefined}
          />
        )}
      </div>
    </div>
  )
}
