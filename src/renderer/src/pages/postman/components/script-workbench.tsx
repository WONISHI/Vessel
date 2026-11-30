import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/sonner"
import { findRequestByKey, keySuggestions, scriptContextAt } from "@/pages/postman/lib/script-hints"
import { ApiDialog, primaryButton, secondaryButton } from "@/pages/postman/components/api-dialog"
import { ApiCodeEditor } from "@/pages/postman/components/code-editor"
import type { ApiRequestRecord, ApiScriptCall, ApiScriptRecord, ApiScriptResult } from "@vessel/type"
import { CircleAlert, CircleCheck, FileCode2, LoaderCircle, Play, Save, Square } from "lucide-react"
import { useEffect, useRef, useState } from "react"

const FLOW_TYPINGS = `
interface FlowResponse { status: number; statusText: string; headers: Record<string, string>; durationMs: number; body: string }
interface FlowError extends Error { status?: number; response?: FlowResponse; data?: any }
interface FlowStep<T = any> extends PromiseLike<T> {
  /** Runs now. What the callback returns (a use() call, a value) is passed to the next step; return nothing to pass the data on. */
  resolve<R = void>(callback: (data: T, response: FlowResponse) => R | PromiseLike<R>): FlowStep<R extends void ? T : any>
  reject(callback: (error: FlowError) => any): FlowStep<any>
  finally(callback: () => void): FlowStep<T>
}
interface FlowCall extends FlowStep<any> {
  /** Fills {{placeholders}}, or overrides the same query parameter / form field / JSON body key; otherwise adds it to the query (GET) or JSON body. */
  params(values: Record<string, unknown>): FlowCall
  headers(values: Record<string, unknown>): FlowCall
  /** Shallow-merges fields into the JSON body. */
  body(values: Record<string, unknown>): FlowCall
}
/** Calls a saved request by id or name. Nothing is sent until .resolve(), .reject() or await. */
declare function use(idOrName: string): FlowCall
declare namespace use { function list(): { id: string; name: string; method: string; url: string }[] }
/** Runs several calls in order; { concurrency } runs them in parallel, { settle } never stops on failure. */
declare function queue(items: (FlowStep | (() => FlowStep))[], options?: { concurrency?: number; settle?: boolean }): FlowStep<any[]>
declare const env: { get(key: string): string | undefined; set(key: string, value: unknown): void; unset(key: string): void; all(): Record<string, string> }
declare function sleep(ms: number): Promise<void>
`

const STARTER = `// 用 use('接口名称或id') 调用已保存的接口，.params({}) 传参，.resolve() 拿结果
use('接口名称').params({ page: 1 }).resolve((data, res) => {
  console.log(res.status, data)
})

// 批量请求：queue([...]).resolve(results => ...)
// queue([use('接口A'), use('接口B')]).resolve(results => console.log(results))
`

const LEVEL_STYLE: Record<string, string> = { log: "text-foreground", info: "text-sky-600", warn: "text-amber-600", error: "text-red-500" }
const errorText = (error: unknown) => String(error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")

/** Editor + output for `use()` / `queue()` scripts that compose saved requests. */
export function ScriptWorkbench({ script, requests, envVariables, onSaved, onEnvUpdates, onClose }: {
  script: ApiScriptRecord | null
  requests: ApiRequestRecord[]
  envVariables: Record<string, string>
  onSaved: (record: ApiScriptRecord) => void
  onEnvUpdates: (updates: Record<string, string | null>) => void
  onClose: () => void
}) {
  const api = window.electronAPI.apiClient
  const [id] = useState(() => script?.id ?? `script-${crypto.randomUUID()}`)
  const [name, setName] = useState(script?.name ?? "未命名脚本")
  const [code, setCode] = useState(script?.code ?? STARTER)
  const [saved, setSaved] = useState(script ? { name: script.name, code: script.code } : null)
  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState<{ level: string; text: string }[]>([])
  const [calls, setCalls] = useState<ApiScriptCall[]>([])
  const [result, setResult] = useState<ApiScriptResult | null>(null)
  const [panel, setPanel] = useState<"output" | "calls">("output")
  const runId = useRef("")
  const requestsRef = useRef(requests)
  const disposables = useRef<{ dispose(): void }[]>([])
  const runRef = useRef<() => void>(() => {})
  const saveRef = useRef<() => void>(() => {})
  const dirty = !saved || saved.name !== name || saved.code !== code

  useEffect(() => () => { disposables.current.forEach((item) => item.dispose()); if (runId.current) void api.cancelScript(runId.current) }, [api])

  const save = async () => {
    try {
      const record = await api.saveScript({ id, name, code, updatedAt: 0 })
      setSaved({ name: record.name, code: record.code })
      setName(record.name)
      onSaved(record)
      toast.success("脚本已保存")
    } catch (error) { toast.error(`保存失败: ${errorText(error)}`) }
  }
  const run = async () => {
    if (running) return
    const current = crypto.randomUUID()
    runId.current = current
    setLogs([]); setCalls([]); setResult(null); setRunning(true)
    const off = api.onScriptEvent((event) => {
      if (event.runId !== current) return
      if (event.type === "log") setLogs((list) => [...list, { level: event.level, text: event.text }])
      else setCalls((list) => [...list, event.call])
    })
    try {
      const outcome = await api.runScript(current, { code, envVariables })
      setResult(outcome)
      if (Object.keys(outcome.envUpdates).length) onEnvUpdates(outcome.envUpdates)
    } catch (error) {
      setResult({ ok: false, error: errorText(error), cancelled: false, durationMs: 0, calls: [], envUpdates: {} })
    } finally { off(); setRunning(false); runId.current = "" }
  }
  // Editor actions and the completion provider outlive a render, so they read the latest closures through refs.
  useEffect(() => {
    requestsRef.current = requests
    runRef.current = () => void run()
    saveRef.current = () => void save()
  })

  const mount = (instance: { addAction: (action: unknown) => void }, monaco: any) => {
    const javascript = monaco.languages.typescript?.javascriptDefaults
    if (javascript) disposables.current.push(javascript.addExtraLib(FLOW_TYPINGS, "ts:vessel-api-flow.d.ts"))
    // Monaco does not suggest inside strings by default, which is exactly where use('…') takes its argument.
    ;(instance as unknown as { updateOptions: (options: object) => void }).updateOptions({ quickSuggestions: { other: true, comments: false, strings: true }, suggestOnTriggerCharacters: true })
    disposables.current.push(monaco.languages.registerCompletionItemProvider("javascript", {
      triggerCharacters: ["'", '"', "`", "{", ",", " "],
      provideCompletionItems(model: any, position: any) {
        const line = model.getLineContent(position.lineNumber)
        const before = model.getValueInRange({ startLineNumber: Math.max(1, position.lineNumber - 8), startColumn: 1, endLineNumber: position.lineNumber, endColumn: position.column })
        const context = scriptContextAt(before)
        if (!context) return { suggestions: [] }
        const kinds = monaco.languages.CompletionItemKind
        if (context.kind === "request") {
          // Replace the whole quoted text, not just what is left of the cursor.
          const after = /^[^'"`)\n]*/.exec(line.slice(position.column - 1))?.[0] ?? ""
          const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: position.column - context.prefix.length, endColumn: position.column + after.length }
          return { suggestions: requestsRef.current.map((item) => ({ label: { label: item.name, description: `${item.method} ${item.id}` }, kind: kinds.Value, insertText: item.id, filterText: `${item.name} ${item.id} ${item.url}`, sortText: item.name, detail: `${item.method} ${item.url}`, documentation: { value: `**${item.name}**\n\n\`${item.id}\`` }, range })) }
        }
        const target = findRequestByKey(requestsRef.current, context.target)
        if (!target) return { suggestions: [] }
        const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: position.column - context.typed.length, endColumn: position.column }
        return { suggestions: keySuggestions(target, context.method).map(({ key, note }) => ({ label: { label: key, description: note }, kind: kinds.Property, insertText: /^[A-Za-z_$][\w$]*$/.test(key) ? `${key}: ` : `'${key}': `, filterText: key, detail: `${target.name} · ${note}`, range })) }
      }
    }))
    instance.addAction({ id: "vessel-run-script", label: "运行脚本", keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter], run: () => runRef.current() })
    instance.addAction({ id: "vessel-save-script", label: "保存脚本", keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS], run: () => saveRef.current() })
  }

  return (
    <ApiDialog onClose={onClose} icon={FileCode2} title={script ? "编辑脚本" : "新建脚本"} description="用 use() 调用接口、queue() 批量请求；⌘/Ctrl + Enter 运行，⌘/Ctrl + S 保存" className="max-w-[1080px]"
      footer={<>
        <Button type="button" size="sm" variant="outline" className={secondaryButton} onClick={onClose}>关闭</Button>
        <Button type="button" size="sm" variant="outline" className={secondaryButton} disabled={!dirty} onClick={() => void save()}><Save className="size-3.5" />保存</Button>
        {running
          ? <Button type="button" size="sm" className="h-8 min-w-16 bg-red-500 text-xs text-white hover:bg-red-600" onClick={() => void api.cancelScript(runId.current)}><Square className="size-3.5" />停止</Button>
          : <Button type="button" size="sm" className={primaryButton} onClick={() => void run()}><Play className="size-3.5" />运行</Button>}
      </>}>
      <div className="-mx-5 -my-4 flex h-[70vh] flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
          <input aria-label="脚本名称" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} className="h-7 min-w-0 flex-1 rounded border bg-transparent px-2 text-xs outline-none focus:border-amber-500" />
          {dirty && <span className="text-[11px] text-amber-600">未保存</span>}
        </div>
        <div className="min-h-0 flex-[3] border-b"><ApiCodeEditor value={code} onChange={setCode} language="javascript" ariaLabel="脚本编辑器" onMount={mount as never} wordWrap={false} /></div>
        <div className="flex min-h-0 flex-[2] flex-col">
          <div role="tablist" className="flex shrink-0 items-center gap-1 border-b px-2 py-1 text-xs">
            {([["output", `输出${logs.length ? ` (${logs.length})` : ""}`], ["calls", `请求 (${calls.length})`]] as const).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={panel === key} onClick={() => setPanel(key)} className={`rounded px-2 py-1 ${panel === key ? "bg-amber-50 font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-400" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>
            ))}
            <span className="ml-auto flex items-center gap-1.5 pr-1 text-[11px] text-muted-foreground" role="status">
              {running ? <><LoaderCircle className="size-3.5 animate-spin text-amber-500" />运行中…</>
                : result ? result.cancelled ? "已停止" : result.ok ? <><CircleCheck className="size-3.5 text-green-600" />完成 · {result.durationMs} ms</> : <><CircleAlert className="size-3.5 text-red-500" />失败</> : "尚未运行"}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2 font-mono text-[11px] leading-relaxed">
            {panel === "output" ? (
              <>
                {logs.map((line, index) => <pre key={index} className={`whitespace-pre-wrap break-all ${LEVEL_STYLE[line.level] ?? ""}`}>{line.text}</pre>)}
                {result?.error && <pre role="alert" className="whitespace-pre-wrap break-all text-red-500">{result.error}</pre>}
                {!logs.length && !result && !running && <p className="text-muted-foreground">点击「运行」后，console 输出显示在这里。</p>}
              </>
            ) : calls.length ? (
              <table className="w-full text-left"><tbody>
                {calls.map((call, index) => (
                  <tr key={index} className="border-b last:border-0">
                    <td className="w-8 py-1 text-muted-foreground">{index + 1}</td>
                    <td className="w-14 font-semibold">{call.method}</td>
                    <td className="max-w-0 truncate pr-2" title={call.url}>{call.name} <span className="text-muted-foreground">{call.url}</span></td>
                    <td className={`w-14 font-semibold ${call.passed ? "text-green-600" : "text-red-500"}`}>{call.status || "ERR"}</td>
                    <td className="w-16 text-right text-muted-foreground">{call.durationMs} ms</td>
                  </tr>
                ))}
              </tbody></table>
            ) : <p className="text-muted-foreground">脚本发出的每个请求会显示在这里。</p>}
          </div>
        </div>
      </div>
    </ApiDialog>
  )
}
