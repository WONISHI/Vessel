import { runInNewContext } from "node:vm"
import type { ApiRequestRecord, ApiResponseData, ApiScriptCall, ApiScriptResult, ApiSendOptions } from "@vessel/type/api-client"

type Row = { key: string; value: string; enabled: boolean; type?: string }
type Level = "log" | "info" | "warn" | "error"
export interface FlowOverrides { params: Record<string, unknown>; headers: Record<string, unknown>; body: Record<string, unknown> }
export interface FlowDeps {
  requests: ApiRequestRecord[]
  send: (options: ApiSendOptions, signal: AbortSignal) => Promise<ApiResponseData>
  onLog: (level: Level, text: string) => void
  onCall: (call: ApiScriptCall) => void
}
export interface FlowSummary { status: number; statusText: string; headers: Record<string, string>; durationMs: number; body: string }

const json = <T,>(text: string | undefined, fallback: T): T => { try { return text ? (JSON.parse(text) as T) : fallback } catch { return fallback } }
const text = (value: unknown) => (typeof value === "string" ? value : value === undefined ? "" : typeof value === "object" && value !== null ? JSON.stringify(value) : String(value))
/** vm errors come from another realm, so `instanceof Error` is unreliable. */
const messageOf = (error: unknown) => (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : String(error))
const placeholder = (key: string) => new RegExp(`\\{\\{\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\}\\}`)

function setQuery(url: string, key: string, value: string) {
  const [base, ...rest] = url.split("?")
  const hash = rest.join("?").split("#")
  const pairs = hash[0] ? hash[0].split("&") : []
  let found = false
  const next = pairs.map((pair) => {
    if (decodeURIComponent(pair.split("=")[0]) !== key) return pair
    found = true
    return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`
  })
  if (!found) next.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
  return `${base}?${next.join("&")}${hash[1] !== undefined ? `#${hash[1]}` : ""}`
}
const setRow = (rows: Row[], key: string, value: string) => {
  const index = rows.findIndex((row) => row.key.toLowerCase() === key.toLowerCase())
  if (index >= 0) rows[index] = { ...rows[index], value, enabled: true }
  else rows.push({ key, value, enabled: true })
}

/**
 * `params` fill `{{name}}` placeholders; a name that is not a placeholder replaces the same query parameter or form field,
 * replaces a top-level JSON body key, and otherwise is added to the query (GET/HEAD/DELETE/OPTIONS) or to the JSON body.
 */
export function buildSendOptions(request: ApiRequestRecord, overrides: FlowOverrides, vars: Record<string, string>): ApiSendOptions {
  const variables = { ...vars }
  const headers = json<Row[]>(request.headers, [])
  const params = json<Row[]>(request.params, [])
  let url = request.url
  let bodyContent = request.bodyContent
  const form = request.bodyType === "form-data" || request.bodyType === "x-www-form-urlencoded"
  let body = form ? json<Row[]>(bodyContent, []) : undefined
  let object = !form && request.bodyType === "raw" && (request.rawType ?? "json") === "json" ? json<Record<string, unknown> | null>(bodyContent, null) : undefined
  const bodyless = /^(GET|HEAD|DELETE|OPTIONS)$/i.test(request.method)
  const haystack = [request.url, request.headers, request.params, request.bodyContent, request.authConfig].join("\n")
  for (const [key, raw] of Object.entries(overrides.params)) {
    const value = text(raw)
    if (placeholder(key).test(haystack)) { variables[key] = value; continue }
    if (params.some((row) => row.key === key) || (url.includes("?") && url.split("?")[1].split("&").some((pair) => decodeURIComponent(pair.split("=")[0]) === key))) {
      if (url.includes("?")) url = setQuery(url, key, value)
      else setRow(params, key, value)
    } else if (body?.some((row) => row.key === key)) setRow(body, key, value)
    else if (object && key in object) object = { ...object, [key]: raw }
    else if (bodyless || (!form && !object && request.bodyType !== "none" && request.bodyType !== "raw")) {
      if (url.includes("?")) url = setQuery(url, key, value)
      else setRow(params, key, value)
    } else if (form) { body = body ?? []; setRow(body, key, value) }
    else object = { ...(object ?? {}), [key]: raw }
  }
  for (const [key, value] of Object.entries(overrides.headers)) setRow(headers, key, text(value))
  if (Object.keys(overrides.body).length) object = { ...(object ?? {}), ...overrides.body }
  let bodyType = request.bodyType
  let rawType = request.rawType
  if (object) { bodyContent = JSON.stringify(object); if (bodyType !== "raw") { bodyType = "raw"; rawType = "json" } if (!headers.some((row) => row.key.toLowerCase() === "content-type")) headers.push({ key: "Content-Type", value: "application/json", enabled: true }) }
  else if (body) bodyContent = JSON.stringify(body)
  return {
    method: request.method, url, headers, params: url.includes("?") ? [] : params, bodyType, bodyContent, rawType,
    authType: request.authType, authConfig: json(request.authConfig, {}), tests: request.tests, preRequestScript: request.preRequest, envVariables: variables
  }
}

/** HTTP 2xx/3xx, and every test passing when the request has tests. */
const succeeded = (res: ApiResponseData) => (res.testResults.length ? res.testResults.every((item) => item.passed) : res.status >= 200 && res.status < 400)
const parse = (res: ApiResponseData) => { if (res.bodyEncoding === "base64") return res.body; try { return JSON.parse(res.body) } catch { return res.body } }

/** Runs a script that composes saved requests with `use()` and `queue()`; the script runs in a node:vm context. */
export async function runFlowScript(code: string, config: { envVariables?: Record<string, string> }, deps: FlowDeps, signal: AbortSignal): Promise<ApiScriptResult> {
  const started = Date.now()
  const vars = { ...(config.envVariables ?? {}) }
  const envUpdates: Record<string, string | null> = {}
  const calls: ApiScriptCall[] = []
  const controller = new AbortController()
  const stop = () => controller.abort()
  signal.addEventListener("abort", stop, { once: true })
  // A tracked chain only fails the script when nothing downstream (a later .resolve/.reject/.finally or an await) consumed it.
  const pending = new Set<{ promise: Promise<unknown>; consumers: () => number }>()
  const unstarted = new Set<Call>()
  let failure: string | undefined
  const fail = (error: unknown) => { failure ??= messageOf(error); controller.abort() }
  const aborted = () => { if (controller.signal.aborted) throw new Error("脚本已停止") }

  class Step implements PromiseLike<unknown> {
    protected promise?: Promise<unknown>
    protected summary?: FlowSummary | FlowSummary[]
    consumers = 0
    constructor(protected start: () => Promise<unknown>) {}
    protected run() { aborted(); return (this.promise ??= this.start()) }
    then<TResult1 = unknown, TResult2 = never>(onFulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null, onRejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null): Promise<TResult1 | TResult2> { this.consumers++; return this.run().then(onFulfilled, onRejected) }
    /** Runs this step now; the next step receives what the callback returns (or the data again when it returns nothing). */
    resolve(callback: (data: any, response: any) => unknown) {
      this.consumers++
      const previous = this.run()
      const next = new Step(async () => {
        const data = await previous
        const out = await callback(data, this.summary)
        return out === undefined ? data : out
      })
      return this.track(next)
    }
    reject(callback: (error: any) => unknown) {
      this.consumers++
      const previous = this.run()
      return this.track(new Step(() => previous.catch((error) => callback(error))))
    }
    finally(callback: () => unknown) {
      this.consumers++
      const previous = this.run()
      return this.track(new Step(async () => { try { return await previous } finally { await callback() } }))
    }
    private track(step: Step) { const promise = step.run(); pending.add({ promise, consumers: () => step.consumers }); promise.catch(() => {}); return step }
  }
  class Call extends Step {
    private overrides: FlowOverrides = { params: {}, headers: {}, body: {} }
    constructor(private request: ApiRequestRecord) {
      super(() => this.execute())
      unstarted.add(this)
    }
    params(values: Record<string, unknown>) { return this.merge("params", values) }
    headers(values: Record<string, unknown>) { return this.merge("headers", values) }
    body(values: Record<string, unknown>) { return this.merge("body", values) }
    private merge(kind: keyof FlowOverrides, values: Record<string, unknown>) {
      if (this.promise) throw new Error(`请求「${this.request.name}」已经发出，不能再修改参数`)
      if (!values || typeof values !== "object") throw new Error("参数必须是对象")
      Object.assign(this.overrides[kind], values)
      return this
    }
    protected run() { unstarted.delete(this); return super.run() }
    private async execute() {
      const options = buildSendOptions(this.request, this.overrides, vars)
      const res = await deps.send(options, controller.signal)
      aborted()
      for (const [key, value] of Object.entries(res.envUpdates ?? {})) { envUpdates[key] = value; if (value === null) delete vars[key]; else vars[key] = value }
      const passed = succeeded(res)
      const call: ApiScriptCall = { requestId: this.request.id, name: this.request.name, method: this.request.method, url: res.request?.url ?? this.request.url, status: res.status, durationMs: res.durationMs, passed, ...(passed ? {} : { error: res.status === 0 ? res.statusText || "请求失败" : res.testResults.find((item) => !item.passed)?.error ?? `HTTP ${res.status}` }) }
      calls.push(call)
      deps.onCall(call)
      this.summary = { status: res.status, statusText: res.statusText, headers: res.headers, durationMs: res.durationMs, body: res.body }
      if (!passed) throw Object.assign(new Error(`${this.request.name}：${call.error}`), { status: res.status, response: this.summary, data: parse(res) })
      return parse(res)
    }
  }
  class Queue extends Step {
    constructor(items: unknown[], options: { concurrency?: number; settle?: boolean } = {}) {
      super(async () => {
        const steps = items.map((item) => (typeof item === "function" ? (item as () => unknown) : () => item))
        const limit = Math.max(1, Math.min(Number(options.concurrency) || 1, 20))
        const out: unknown[] = new Array(steps.length)
        const summaries: (FlowSummary | undefined)[] = new Array(steps.length)
        let index = 0
        let broken: unknown
        const worker = async () => {
          while (index < steps.length && broken === undefined) {
            const mine = index++
            try {
              const step = steps[mine]() as Step
              const data = await step
              out[mine] = options.settle ? { ok: true, data } : data
              summaries[mine] = (step as unknown as { summary?: FlowSummary }).summary as FlowSummary | undefined
            } catch (error) {
              if (!options.settle) { broken = error; throw error }
              out[mine] = { ok: false, error: messageOf(error) }
            }
          }
        }
        await Promise.all(Array.from({ length: Math.min(limit, steps.length) }, worker))
        this.summary = summaries as FlowSummary[]
        return out
      })
    }
  }

  const find = (key: unknown): ApiRequestRecord => {
    const wanted = text(key).trim()
    const byId = deps.requests.find((item) => item.id === wanted)
    if (byId) return byId
    const named = deps.requests.filter((item) => item.name === wanted)
    if (named.length === 1) return named[0]
    if (named.length > 1) throw new Error(`有 ${named.length} 个接口叫「${wanted}」，请改用接口 id：${named.map((item) => item.id).join("、")}`)
    throw new Error(`找不到接口「${wanted}」`)
  }
  const use = Object.assign((key: unknown) => new Call(find(key)), { list: () => deps.requests.map((item) => ({ id: item.id, name: item.name, method: item.method, url: item.url })) })
  const queue = (items: unknown, options?: { concurrency?: number; settle?: boolean }) => {
    if (!Array.isArray(items)) throw new Error("queue() 需要传入数组，例如 queue([use('a'), use('b')])")
    return new Queue(items, options)
  }
  const env = {
    get: (key: string) => vars[key],
    set: (key: string, value: unknown) => { vars[key] = text(value); envUpdates[key] = vars[key] },
    unset: (key: string) => { delete vars[key]; envUpdates[key] = null },
    all: () => ({ ...vars })
  }
  const sleep = (ms: number) => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, Math.max(0, Math.min(Number(ms) || 0, 300_000)))
    controller.signal.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("脚本已停止")) }, { once: true })
  })
  const format = (value: unknown) => (typeof value === "string" ? value : (() => { try { return JSON.stringify(value, null, 2) ?? String(value) } catch { return String(value) } })())
  const log = (level: Level) => (...args: unknown[]): void => { deps.onLog(level, args.map(format).join(" ")) }
  const timeout = setTimeout(() => fail(new Error("脚本运行超过 10 分钟，已停止")), 10 * 60_000)

  try {
    const body = runInNewContext(`(async () => {\n${code}\n})()`, { use, queue, env, sleep, console: { log: log("log"), info: log("info"), warn: log("warn"), error: log("error") } }, { timeout: 5000, filename: "script.js" }) as Promise<unknown>
    pending.add({ promise: body, consumers: () => 0 })
    body.catch(() => {})
    // Chains started with .resolve() without await keep running after the script body returns.
    while (pending.size) {
      const batch = [...pending]
      const settled = await Promise.allSettled(batch.map((entry) => entry.promise))
      batch.forEach((entry, index) => {
        pending.delete(entry)
        const outcome = settled[index]
        if (outcome.status === "rejected" && entry.consumers() === 0) fail(outcome.reason)
      })
    }
    for (const call of unstarted) deps.onLog("warn", `use('${call["request"].name}') 没有执行：请调用 .resolve() 或使用 await`)
  } catch (error) {
    fail(error)
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener("abort", stop)
  }
  const cancelled = signal.aborted
  return { ok: !failure && !cancelled, ...(failure && !cancelled ? { error: failure } : {}), cancelled, durationMs: Date.now() - started, calls, envUpdates }
}
