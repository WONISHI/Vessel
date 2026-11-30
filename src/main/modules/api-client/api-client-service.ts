import { type ApiClientStore } from "@main/modules/api-client/store"
import { cookieHeaderFor, parseSetCookie } from "@main/modules/api-client/cookie-jar"
import { runFlowScript } from "@main/modules/api-client/flow-runner"
import { runApiScript, type ScriptRequest } from "@main/modules/api-client/script-runner"
import { readFile, stat } from "node:fs/promises"
import { basename } from "node:path"
import type { ApiRequestRecord, ApiResponseData, ApiRunConfig, ApiScriptEvent, ApiScriptResult, ApiScriptRunConfig, ApiRunEvent, ApiRunItem, ApiRunResult, ApiSendOptions, ApiTestResult } from "@vessel/type/api-client"
export type { ApiResponseData, ApiSendOptions, ApiTestResult } from "@vessel/type/api-client"

/** 替换字符串中的 {{variable}} 为对应的值 */
export function interpolateVariables(template: string, vars: Record<string, string>): string {
  if (!template) return ""
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    return vars[key] !== undefined ? vars[key] : `{{${key}}}`
  })
}

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024
const BINARY_TYPE = /^(image|audio|video)\/|application\/(pdf|zip|octet-stream|gzip)/i
const parseJson = <T,>(text: string | undefined, fallback: T): T => {
  try { return text ? (JSON.parse(text) as T) : fallback } catch { return fallback }
}

type ApiRunProgress = DistributiveOmit<ApiRunEvent, "runId">
type DistributiveOmit<T, K extends keyof any> = T extends unknown ? Omit<T, K> : never

export class ApiClientService {
  /** Initializes the instance and its required dependencies. */
  constructor(private store: ApiClientStore, private operate: <T>(action: () => T) => Promise<T> = action => Promise.resolve().then(action)) {}

  /** Sends request. */
  async sendRequest(options: ApiSendOptions, cancel?: AbortSignal): Promise<ApiResponseData> {
    const vars = { ...(options.envVariables || {}) }
    const envUpdates: Record<string, string | null> = {}
    const logs: string[] = []
    const testResults: ApiTestResult[] = []
    const draft: ScriptRequest = { method: (options.method || "GET").toUpperCase(), url: options.url.trim(), headers: {} }
    for (const h of options.headers || []) if (h.enabled && h.key) draft.headers[h.key] = h.value

    const pre = runApiScript(options.preRequestScript || "", { vars, envUpdates, request: draft })
    logs.push(...pre.logs)
    testResults.push(...pre.tests)
    if (pre.error) testResults.push({ name: "Pre-request Script", passed: false, error: pre.error })

    const method = draft.method
    let rawUrl = interpolateVariables(draft.url, vars)
    if (!/^https?:\/\//i.test(rawUrl)) rawUrl = `https://${rawUrl}`
    let urlObj: URL
    try {
      urlObj = new URL(rawUrl)
    } catch {
      return this.failure(options, method, rawUrl, `无效的 URL：${rawUrl}`, "Invalid URL", 0, { testResults, envUpdates, logs, headers: {} })
    }

    for (const p of options.params || []) {
      if (p.enabled && p.key) urlObj.searchParams.append(interpolateVariables(p.key, vars), interpolateVariables(p.value, vars))
    }

    const reqHeaders: Record<string, string> = {}
    for (const [key, value] of Object.entries(draft.headers)) reqHeaders[interpolateVariables(key, vars)] = interpolateVariables(value, vars)
    const hasHeader = (name: string) => Object.keys(reqHeaders).some((key) => key.toLowerCase() === name.toLowerCase())

    if (options.authType === "bearer" && options.authConfig?.token) {
      reqHeaders["Authorization"] = `Bearer ${interpolateVariables(options.authConfig.token, vars)}`
    } else if (options.authType === "basic" && options.authConfig?.username) {
      const u = interpolateVariables(options.authConfig.username, vars)
      const p = interpolateVariables(options.authConfig.password || "", vars)
      reqHeaders["Authorization"] = `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`
    } else if (options.authType === "apiKey" && options.authConfig?.apiKeyName && options.authConfig?.apiKeyValue) {
      const keyName = interpolateVariables(options.authConfig.apiKeyName, vars)
      const keyValue = interpolateVariables(options.authConfig.apiKeyValue, vars)
      if (options.authConfig.apiKeyLocation === "query") urlObj.searchParams.append(keyName, keyValue)
      else reqHeaders[keyName] = keyValue
    }

    let bodyData: BodyInit | undefined = undefined
    if (method !== "GET" && method !== "HEAD") {
      if (options.bodyType === "raw") {
        bodyData = interpolateVariables(options.bodyContent || "", vars)
        if (!hasHeader("Content-Type")) {
          reqHeaders["Content-Type"] = options.rawType === "json" ? "application/json; charset=utf-8" : options.rawType === "html" ? "text/html; charset=utf-8" : options.rawType === "xml" ? "application/xml; charset=utf-8" : options.rawType === "javascript" ? "application/javascript; charset=utf-8" : "text/plain; charset=utf-8"
        }
      } else if (options.bodyType === "x-www-form-urlencoded" || options.bodyType === "form-data") {
        const fields = parseJson<{ key: string; value: string; enabled: boolean; type?: "text" | "file" }[]>(options.bodyContent, [])
        if (options.bodyType === "form-data") {
          const form = new FormData()
          for (const f of fields) {
            if (!f.enabled || !f.key) continue
            if (f.type !== "file") {
              form.append(interpolateVariables(f.key, vars), interpolateVariables(f.value, vars))
              continue
            }
            if (!f.value) continue
            try {
              const info = await stat(f.value)
              if (!info.isFile()) throw new Error("不是文件")
              if (info.size > MAX_UPLOAD_BYTES) throw new Error("文件超过 200 MB")
              form.append(interpolateVariables(f.key, vars), new Blob([await readFile(f.value)]), basename(f.value))
            } catch (error) {
              return this.failure(options, method, urlObj.toString(), `无法读取上传文件 ${f.value}：${error instanceof Error ? error.message : String(error)}`, "File Error", 0, { testResults, envUpdates, logs, headers: reqHeaders, vars })
            }
          }
          bodyData = form
        } else {
          const usp = new URLSearchParams()
          for (const f of fields) if (f.enabled && f.key) usp.append(interpolateVariables(f.key, vars), interpolateVariables(f.value, vars))
          bodyData = usp.toString()
          if (!hasHeader("Content-Type")) reqHeaders["Content-Type"] = "application/x-www-form-urlencoded"
        }
      }
    }

    if (options.useCookieJar !== false && !hasHeader("Cookie")) {
      const cookie = cookieHeaderFor(await this.operate(() => this.store.listCookies()), urlObj)
      if (cookie) reqHeaders["Cookie"] = cookie
    }

    const startTime = Date.now()
    const controller = new AbortController()
    const timeoutMs = options.timeoutMs || 30000
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    cancel?.addEventListener("abort", () => controller.abort(), { once: true })
    const finalRequest = { method, url: urlObj.toString(), headers: { ...reqHeaders } }

    try {
      const response = await fetch(finalRequest.url, { method, headers: reqHeaders, body: bodyData, signal: controller.signal })
      const resHeaders: Record<string, string> = {}
      response.headers.forEach((val, key) => {
        resHeaders[key] = val
      })
      const cookies = response.headers.getSetCookie?.() ?? []
      if (options.useCookieJar !== false && cookies.length) {
        await this.operate(() => this.store.saveCookies(cookies.map((header) => parseSetCookie(header, new URL(response.url || finalRequest.url))).filter((item) => item !== null)))
      }
      const contentType = response.headers.get("content-type") || ""
      const binary = BINARY_TYPE.test(contentType)
      const buffer = Buffer.from(await response.arrayBuffer())
      clearTimeout(timeout)
      const durationMs = Date.now() - startTime
      const textBody = binary ? buffer.toString("base64") : buffer.toString("utf-8")

      const tests = runApiScript(options.tests || "", {
        vars,
        envUpdates,
        request: finalRequest,
        response: { code: response.status, status: response.statusText, responseTime: durationMs, headers: resHeaders, body: binary ? "" : textBody }
      })
      logs.push(...tests.logs)
      testResults.push(...tests.tests)
      if (tests.error) testResults.push({ name: "Script Execution", passed: false, error: tests.error })

      await this.operate(() => this.store.addHistory({
        method,
        url: finalRequest.url,
        status: response.status,
        statusText: response.statusText,
        durationMs,
        sizeBytes: buffer.byteLength,
        requestData: JSON.stringify(options),
        responsePreview: binary ? `[binary ${contentType}]` : textBody.slice(0, 500),
        createdAt: Date.now()
      }))

      return {
        status: response.status,
        statusText: response.statusText,
        headers: resHeaders,
        cookies,
        durationMs,
        sizeBytes: buffer.byteLength,
        body: textBody,
        bodyEncoding: binary ? "base64" : "text",
        contentType,
        testResults,
        envUpdates,
        logs,
        request: finalRequest
      }
    } catch (err: any) {
      clearTimeout(timeout)
      const isAbort = err.name === "AbortError" && !cancel?.aborted
      const message = isAbort ? `请求超时 (${timeoutMs}ms)` : err.cause?.message ? `${err.message}: ${err.cause.message}` : err.message || String(err)
      return this.failure(options, method, finalRequest.url, message, isAbort ? "Timeout" : "Error", Date.now() - startTime, { testResults, envUpdates, logs, headers: reqHeaders, vars })
    }
  }

  /** Builds (and records) a failed response, still running the tests script against it. */
  private async failure(options: ApiSendOptions, method: string, url: string, message: string, statusText: string, durationMs: number, context: { testResults: ApiTestResult[]; envUpdates: Record<string, string | null>; logs: string[]; headers: Record<string, string>; vars?: Record<string, string> }): Promise<ApiResponseData> {
    const tests = runApiScript(options.tests || "", {
      vars: context.vars ?? { ...(options.envVariables || {}) },
      envUpdates: context.envUpdates,
      request: { method, url, headers: context.headers },
      response: { code: 0, status: statusText, responseTime: durationMs, headers: {}, body: message }
    })
    context.logs.push(...tests.logs)
    context.testResults.push(...tests.tests)
    if (tests.error) context.testResults.push({ name: "Script Execution", passed: false, error: tests.error })
    const sizeBytes = Buffer.byteLength(message, "utf-8")
    await this.operate(() => this.store.addHistory({ method, url, status: 0, statusText, durationMs, sizeBytes, requestData: JSON.stringify(options), responsePreview: message, createdAt: Date.now() }))
    return { status: 0, statusText, headers: {}, cookies: [], durationMs, sizeBytes, body: message, bodyEncoding: "text", contentType: "text/plain", testResults: context.testResults, envUpdates: context.envUpdates, logs: context.logs, request: { method, url, headers: context.headers } }
  }

  /** 批量运行 (Runner)：按所选顺序逐次迭代执行，脚本设置的变量在后续请求中生效，支持取消 */
  /** Runs a `use()` / `queue()` script against the saved requests; progress is reported through `onEvent`. */
  async runScript(config: ApiScriptRunConfig, signal: AbortSignal, onEvent: (event: DistributiveOmit<ApiScriptEvent, "runId">) => void): Promise<ApiScriptResult> {
    const requests = await this.operate(() => this.store.listRequests())
    return runFlowScript(String(config.code ?? ""), { envVariables: config.envVariables }, {
      requests,
      send: (options, cancel) => this.sendRequest(options, cancel),
      onLog: (level, text) => onEvent({ type: "log", level, text }),
      onCall: (call) => onEvent({ type: "call", call })
    }, signal)
  }

  async runBatch(config: ApiRunConfig, signal: AbortSignal, onEvent: (event: ApiRunProgress) => void): Promise<ApiRunResult> {
    const byId = new Map((await this.operate(() => this.store.listRequests())).map((item) => [item.id, item]))
    const requests = config.requestIds.map((id) => byId.get(id)).filter((item): item is ApiRequestRecord => !!item)
    const rows = config.dataset?.length ? config.dataset : Array.from({ length: Math.max(1, Math.min(config.iterations ?? 1, 1000)) }, () => ({}) as Record<string, string>)
    const total = requests.length * rows.length
    const base = { ...(config.envVariables || {}) }
    const envUpdates: Record<string, string | null> = {}
    const results: ApiRunItem[] = []
    let stopped = false
    onEvent({ type: "start", total })
    outer: for (let iteration = 0; iteration < rows.length; iteration++) {
      const vars = { ...base, ...rows[iteration] }
      for (const req of requests) {
        if (signal.aborted) break outer
        if (results.length && config.delayMs) {
          await new Promise<void>((resolve) => { const timer = setTimeout(resolve, config.delayMs); signal.addEventListener("abort", () => { clearTimeout(timer); resolve() }, { once: true }) })
          if (signal.aborted) break outer
        }
        const res = await this.sendRequest({
          method: req.method,
          url: req.url,
          headers: parseJson(req.headers, []),
          params: req.url.includes("?") ? [] : parseJson(req.params, []),
          bodyType: req.bodyType,
          bodyContent: req.bodyContent,
          rawType: req.rawType,
          authType: req.authType,
          authConfig: parseJson(req.authConfig, {}),
          tests: req.tests,
          preRequestScript: req.preRequest,
          envVariables: vars
        }, signal)
        if (signal.aborted) break outer
        for (const [key, value] of Object.entries(res.envUpdates || {})) {
          envUpdates[key] = value
          if (value === null) { delete vars[key]; delete base[key] } else { vars[key] = value; base[key] = value }
        }
        const passed = res.testResults.length === 0 ? res.status >= 200 && res.status < 400 : res.testResults.every((t) => t.passed)
        const item: ApiRunItem = { iteration: iteration + 1, requestId: req.id, name: req.name, method: req.method, url: res.request?.url ?? req.url, status: res.status, durationMs: res.durationMs, passed, testResults: res.testResults }
        results.push(item)
        onEvent({ type: "item", item, done: results.length, total })
        if (!passed && config.stopOnFailure) { stopped = true; break outer }
      }
    }
    const passed = results.filter((item) => item.passed).length
    return { total, passed, failed: results.length - passed, iterations: rows.length, cancelled: signal.aborted, stopped, results, envUpdates }
  }
}
