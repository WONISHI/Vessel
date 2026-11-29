import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/sonner"
import { ApiCheckbox } from "@/pages/postman/components/api-controls"
import { ApiDialog, primaryButton, secondaryButton } from "@/pages/postman/components/api-dialog"
import { parseDataset, type DatasetRow } from "@/pages/postman/lib/dataset"
import { METHOD_COLOR } from "@/pages/postman/lib/model"
import type { ApiCollectionRecord, ApiRequestRecord, ApiRunEvent, ApiRunItem, ApiRunResult } from "@vessel/type"
import { ArrowDown, ArrowUp, FileUp, Play, Square, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
const byOrder = <T extends { sortOrder?: number }>(list: T[]) => [...list].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))

/** Requests of a collection and its sub-folders in tree order. */
function collectionRequests(collectionId: string, collections: ApiCollectionRecord[], requests: ApiRequestRecord[]): ApiRequestRecord[] {
  return [
    ...byOrder(requests.filter((item) => item.collectionId === collectionId)),
    ...byOrder(collections.filter((item) => item.parentId === collectionId)).flatMap((item) => collectionRequests(item.id, collections, requests))
  ]
}

interface RunnerDialogProps {
  collection: ApiCollectionRecord
  collections: ApiCollectionRecord[]
  requests: ApiRequestRecord[]
  envName?: string
  envVariables: Record<string, string>
  onFinished: (result: ApiRunResult) => void
  onClose: () => void
}

type Entry = { request: ApiRequestRecord; selected: boolean }

/** Collection Runner: pick/reorder requests, set iterations, data file, delay and failure policy, then watch live progress. */
export function RunnerDialog({ collection, collections, requests, envName, envVariables, onFinished, onClose }: RunnerDialogProps) {
  const [entries, setEntries] = useState<Entry[]>(() => collectionRequests(collection.id, collections, requests).map((request) => ({ request, selected: true })))
  const [iterations, setIterations] = useState(1)
  const [delayMs, setDelayMs] = useState(0)
  const [stopOnFailure, setStopOnFailure] = useState(false)
  const [dataset, setDataset] = useState<{ name: string; rows: DatasetRow[] } | null>(null)
  const [phase, setPhase] = useState<"config" | "running" | "done">("config")
  const [items, setItems] = useState<ApiRunItem[]>([])
  const [total, setTotal] = useState(0)
  const [result, setResult] = useState<ApiRunResult | null>(null)
  const [error, setError] = useState("")
  const file = useRef<HTMLInputElement>(null)
  const runId = useRef("")
  const selected = useMemo(() => entries.filter((entry) => entry.selected), [entries])
  const passes = dataset ? dataset.rows.length : iterations

  useEffect(() => window.electronAPI.apiClient.onRunEvent((event: ApiRunEvent) => {
    if (event.runId !== runId.current) return
    if (event.type === "start") setTotal(event.total)
    else setItems((current) => [...current, event.item])
  }), [])

  const move = (index: number, delta: number) => setEntries((current) => {
    const next = [...current]
    const target = index + delta
    if (target < 0 || target >= next.length) return current
    ;[next[index], next[target]] = [next[target], next[index]]
    return next
  })

  const start = async () => {
    runId.current = `run-${crypto.randomUUID()}`
    setItems([]); setTotal(selected.length * passes); setResult(null); setError(""); setPhase("running")
    try {
      const outcome = await window.electronAPI.apiClient.runBatch(runId.current, {
        requestIds: selected.map((entry) => entry.request.id),
        iterations,
        dataset: dataset?.rows,
        delayMs,
        stopOnFailure,
        envVariables
      })
      setResult(outcome)
      onFinished(outcome)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setPhase("done")
    }
  }

  const importDataset = async (picked: File) => {
    try {
      if (picked.size > 5 * 1024 * 1024) throw new Error("数据文件不能超过 5 MB")
      setDataset({ name: picked.name, rows: parseDataset(picked.name, await picked.text()) })
    } catch (reason) {
      toast.error(`读取数据文件失败: ${errorText(reason)}`)
    }
  }

  const passed = items.filter((item) => item.passed).length
  const percent = total ? Math.round((items.length / total) * 100) : 0
  const columns = dataset ? Object.keys(dataset.rows[0] ?? {}) : []
  const field = "flex flex-col gap-1.5 text-[11px] font-medium text-stone-500"

  const description = phase === "config"
    ? `已选 ${selected.length} / ${entries.length} 个请求${envName ? ` · 环境：${envName}` : ""}`
    : `${items.length} / ${total} · 通过 ${passed} · 失败 ${items.length - passed}${result?.cancelled ? " · 已取消" : result?.stopped ? " · 因失败而停止" : ""}`

  const footer = phase === "config"
    ? <>
      <Button type="button" variant="outline" size="sm" className={secondaryButton} onClick={onClose}>取消</Button>
      <Button type="button" size="sm" className={primaryButton} disabled={!selected.length} onClick={() => void start()}><Play className="size-3.5" />运行 {selected.length * passes} 次请求</Button>
    </>
    : phase === "running"
      ? <Button type="button" size="sm" variant="outline" className={secondaryButton} onClick={() => void window.electronAPI.apiClient.cancelRun(runId.current)}><Square className="size-3.5" />取消运行</Button>
      : <>
        <Button type="button" variant="outline" size="sm" className={secondaryButton} onClick={() => setPhase("config")}>返回配置</Button>
        <Button type="button" size="sm" className={primaryButton} onClick={onClose}>完成</Button>
      </>

  return (
    <ApiDialog onClose={phase === "running" ? () => undefined : onClose} icon={Play} title={`运行：${collection.name}`} description={description} className="max-w-[680px]" footer={footer}>
      {phase === "config" ? (
        <div className="space-y-4">
          <section>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-stone-500">
              <span>请求（按顺序执行）</span>
              <span className="flex gap-3">
                <button type="button" className="hover:text-amber-600" onClick={() => setEntries((current) => current.map((entry) => ({ ...entry, selected: true })))}>全选</button>
                <button type="button" className="hover:text-amber-600" onClick={() => setEntries((current) => current.map((entry) => ({ ...entry, selected: false })))}>全不选</button>
              </span>
            </div>
            {entries.length === 0 ? <p className="rounded-md border py-6 text-center text-muted-foreground">集合中没有请求</p> : (
              <div className="max-h-56 divide-y overflow-y-auto rounded-md border">
                {entries.map((entry, index) => (
                  <div key={entry.request.id} className="flex items-center gap-2 px-2.5 py-1.5">
                    <ApiCheckbox aria-label={`选择 ${entry.request.name}`} checked={entry.selected} onCheckedChange={(value) => setEntries((current) => current.map((item, i) => (i === index ? { ...item, selected: value === true } : item)))} />
                    <span className={`w-10 shrink-0 text-[10px] font-bold ${METHOD_COLOR[entry.request.method] ?? ""}`}>{entry.request.method}</span>
                    <span className={`min-w-0 flex-1 truncate ${entry.selected ? "" : "text-muted-foreground line-through"}`}>{entry.request.name}</span>
                    <button type="button" aria-label="上移" disabled={index === 0} className="rounded p-0.5 text-stone-400 hover:text-amber-600 disabled:opacity-30" onClick={() => move(index, -1)}><ArrowUp className="size-3.5" /></button>
                    <button type="button" aria-label="下移" disabled={index === entries.length - 1} className="rounded p-0.5 text-stone-400 hover:text-amber-600 disabled:opacity-30" onClick={() => move(index, 1)}><ArrowDown className="size-3.5" /></button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-2 gap-4">
            <label className={field}>迭代次数{dataset && "（由数据文件行数决定）"}
              <Input type="number" min={1} max={1000} disabled={!!dataset} value={dataset ? dataset.rows.length : iterations} onChange={(event) => setIterations(Math.max(1, Math.min(1000, Number(event.target.value) || 1)))} className="h-8 text-xs" />
            </label>
            <label className={field}>请求间隔（毫秒）
              <Input type="number" min={0} max={60000} value={delayMs} onChange={(event) => setDelayMs(Math.max(0, Math.min(60000, Number(event.target.value) || 0)))} className="h-8 text-xs" />
            </label>
          </div>

          <section className={field}>
            数据文件（CSV / JSON，每行一次迭代，列名即变量 {"{{列名}}"}）
            <input hidden ref={file} type="file" accept=".csv,.json" aria-label="数据文件" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) void importDataset(picked) }} />
            {dataset ? (
              <div className="rounded-md border px-2.5 py-2 font-normal text-stone-700 dark:text-stone-300">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">{dataset.name} · {dataset.rows.length} 行</span>
                  <button type="button" aria-label="移除数据文件" className="text-stone-400 hover:text-red-500" onClick={() => setDataset(null)}><X className="size-3.5" /></button>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">变量：{columns.length ? columns.join(", ") : "（无列）"}</p>
              </div>
            ) : (
              <Button type="button" variant="outline" size="sm" className={`${secondaryButton} w-fit`} onClick={() => file.current?.click()}><FileUp className="size-3.5" />选择数据文件</Button>
            )}
          </section>

          <label className="flex items-center gap-2 text-xs">
            <ApiCheckbox checked={stopOnFailure} onCheckedChange={(value) => setStopOnFailure(value === true)} />
            某个请求失败后立即停止
          </label>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700"><div className="h-full bg-amber-500 transition-all" style={{ width: `${percent}%` }} /></div>
          {error && <p role="alert" className="rounded-md bg-red-50 px-2.5 py-2 text-[11px] text-red-600 dark:bg-red-950/30 dark:text-red-400">运行失败：{error}</p>}
          {items.length === 0 && !error && <p className="py-6 text-center text-muted-foreground">正在发送请求…</p>}
          <div className="space-y-1.5">
            {items.map((item, index) => (
              <details key={index} className={`rounded-md border px-2.5 py-1.5 ${item.passed ? "" : "border-red-200 dark:border-red-900"}`}>
                <summary className="flex cursor-pointer list-none items-center gap-2">
                  <span className={`w-9 shrink-0 font-bold ${item.passed ? "text-green-600" : "text-red-600"}`}>{item.passed ? "PASS" : "FAIL"}</span>
                  {passes > 1 && <span className="shrink-0 rounded bg-stone-100 px-1.5 text-[10px] text-stone-500 dark:bg-white/10">#{item.iteration}</span>}
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  <span className="shrink-0 font-mono text-muted-foreground">{item.status || "ERR"} · {item.durationMs} ms</span>
                </summary>
                <div className="mt-1.5 space-y-0.5 pl-11 text-[11px]">
                  <div className="truncate font-mono text-muted-foreground">{item.method} {item.url}</div>
                  {item.testResults.map((test, testIndex) => <div key={testIndex} className={test.passed ? "text-green-700 dark:text-green-400" : "text-red-600"}>{test.passed ? "✓" : "✗"} {test.name}{test.error ? `：${test.error}` : ""}</div>)}
                </div>
              </details>
            ))}
          </div>
          {result && Object.keys(result.envUpdates).length > 0 && <p className="pt-1 text-[11px] text-muted-foreground">脚本更新了 {Object.keys(result.envUpdates).length} 个环境变量</p>}
        </div>
      )}
    </ApiDialog>
  )
}
