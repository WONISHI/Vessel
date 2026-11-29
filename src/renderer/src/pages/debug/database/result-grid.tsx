import { Checkbox } from "@/components/ui/checkbox"
import type { DbColumn } from "@vessel/type"
import { useState } from "react"

const MAX_TEXT = 300
const display = (value: unknown) => (typeof value === "string" ? (value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value) : String(value))

interface ResultGridProps {
  columns: DbColumn[]
  rows: unknown[][]
  /** Row offset used for the row-number column. */
  offset?: number
  selected?: Set<number>
  onToggleRow?: (index: number) => void
  onToggleAll?: (checked: boolean) => void
  /** Enables double-click editing; value `null` writes SQL NULL. */
  onEditCell?: (row: number, column: number, value: string | null) => Promise<void>
  primaryKeys?: string[]
}

/** Scrollable result table with sticky header, optional row selection and inline cell editing. */
export function ResultGrid({ columns, rows, offset = 0, selected, onToggleRow, onToggleAll, onEditCell, primaryKeys = [] }: ResultGridProps) {
  const [editing, setEditing] = useState<{ row: number; column: number; value: string } | null>(null)
  const selectable = !!selected && !!onToggleRow
  const allChecked = selectable && rows.length > 0 && selected.size === rows.length

  const commit = async (value: string | null) => {
    const target = editing
    setEditing(null)
    if (!target || !onEditCell) return
    await onEditCell(target.row, target.column, value)
  }

  return (
    <div className="h-full overflow-auto text-xs">
      <table className="w-max min-w-full border-separate border-spacing-0">
        <thead className="sticky top-0 z-10 bg-stone-100 dark:bg-stone-800">
          <tr>
            {selectable && (
              <th className="w-8 border-b border-r px-2 py-1.5 text-center"><Checkbox aria-label="全选" checked={allChecked} onCheckedChange={(value) => onToggleAll?.(value === true)} className="size-3.5" /></th>
            )}
            <th className="w-10 border-b border-r px-2 py-1.5 text-right font-normal text-muted-foreground">#</th>
            {columns.map((column) => (
              <th key={column.name} className="whitespace-nowrap border-b border-r px-3 py-1.5 text-left font-semibold">
                {column.name}{primaryKeys.includes(column.name) && <span className="ml-1 text-amber-500" title="主键">●</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className={selected?.has(rowIndex) ? "bg-green-50 dark:bg-green-500/10" : "hover:bg-stone-50 dark:hover:bg-white/5"}>
              {selectable && <td className="border-b border-r px-2 text-center"><Checkbox aria-label={`选择第 ${offset + rowIndex + 1} 行`} checked={selected.has(rowIndex)} onCheckedChange={() => onToggleRow?.(rowIndex)} className="size-3.5" /></td>}
              <td className="border-b border-r px-2 py-1 text-right text-muted-foreground">{offset + rowIndex + 1}</td>
              {row.map((value, columnIndex) => {
                const isEditing = editing?.row === rowIndex && editing.column === columnIndex
                return (
                  <td key={columnIndex} title={typeof value === "string" && value.length > MAX_TEXT ? value.slice(0, 2000) : undefined}
                    className="max-w-[360px] border-b border-r px-3 py-1 font-mono"
                    onDoubleClick={() => { if (onEditCell) setEditing({ row: rowIndex, column: columnIndex, value: value === null ? "" : String(value) }) }}>
                    {isEditing ? (
                      <span className="flex items-center gap-1">
                        <input autoFocus aria-label="编辑单元格" className="min-w-24 flex-1 rounded border border-green-500 bg-background px-1 py-0.5 outline-none" value={editing.value}
                          onChange={(event) => setEditing({ ...editing, value: event.target.value })}
                          onKeyDown={(event) => { if (event.key === "Enter") void commit(editing.value); else if (event.key === "Escape") setEditing(null) }}
                          onBlur={() => setEditing(null)} />
                        <button type="button" className="rounded border px-1 text-[10px] text-muted-foreground hover:text-foreground" onMouseDown={(event) => { event.preventDefault(); void commit(null) }}>NULL</button>
                      </span>
                    ) : value === null ? <span className="italic text-muted-foreground">NULL</span> : <span className="block truncate">{display(value)}</span>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="py-8 text-center text-muted-foreground">{columns.length ? "没有数据" : "执行 SQL 后在这里显示结果"}</p>}
    </div>
  )
}
