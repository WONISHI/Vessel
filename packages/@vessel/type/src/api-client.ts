export interface ApiSendOptions {
  method: string
  url: string
  headers?: { key: string; value: string; enabled: boolean }[]
  params?: { key: string; value: string; enabled: boolean }[]
  bodyType?: "none" | "form-data" | "x-www-form-urlencoded" | "raw" | "binary"
  bodyContent?: string
  rawType?: "json" | "text" | "html" | "xml" | "javascript"
  authType?: "none" | "bearer" | "basic" | "apiKey"
  authConfig?: {
    token?: string
    username?: string
    password?: string
    apiKeyName?: string
    apiKeyValue?: string
    apiKeyLocation?: "header" | "query"
  }
  tests?: string
  /** Postman-style script executed before the request is built; may mutate env vars and the request. */
  preRequestScript?: string
  timeoutMs?: number
  envVariables?: Record<string, string>
  /** Attach/store cookies via the persistent cookie jar (default true). */
  useCookieJar?: boolean
}

export interface ApiTestResult {
  name: string
  passed: boolean
  error?: string
}

export interface ApiResponseData {
  status: number
  statusText: string
  headers: Record<string, string>
  cookies: string[]
  durationMs: number
  sizeBytes: number
  body: string
  contentType: string
  /** "base64" when the body is binary (e.g. images) and `body` holds base64 data. */
  bodyEncoding?: "text" | "base64"
  testResults: ApiTestResult[]
  /** Env vars changed by scripts: string = set, null = unset. */
  envUpdates?: Record<string, string | null>
  /** console.* output captured from scripts. */
  logs?: string[]
  /** Final request after scripts and interpolation. */
  request?: { method: string; url: string; headers: Record<string, string> }
}

export interface ApiCookieRecord {
  domain: string
  path: string
  name: string
  value: string
  expires: number | null
  secure: boolean
  httpOnly: boolean
}

export interface ApiRunConfig {
  /** Requests to run, in execution order. */
  requestIds: string[]
  /** Number of passes over the request list; ignored when `dataset` is set (one pass per row). */
  iterations?: number
  /** One object per iteration; keys become variables available as {{key}}. */
  dataset?: Record<string, string>[]
  delayMs?: number
  stopOnFailure?: boolean
  envVariables?: Record<string, string>
}

export interface ApiRunItem {
  iteration: number
  requestId: string
  name: string
  method: string
  url: string
  status: number
  durationMs: number
  passed: boolean
  testResults: ApiTestResult[]
}

export interface ApiRunResult {
  total: number
  passed: number
  failed: number
  iterations: number
  cancelled: boolean
  stopped: boolean
  results: ApiRunItem[]
  envUpdates: Record<string, string | null>
}

export type ApiRunEvent =
  | { runId: string; type: "start"; total: number }
  | { runId: string; type: "item"; item: ApiRunItem; done: number; total: number }

export interface ApiImportPayload {
  environments?: ApiEnvironmentRecord[]
  collections: { id: string; name: string; parentId: string | null }[]
  requests: ApiRequestRecord[]
}

export interface ApiOrderItem {
  kind: "collection" | "request"
  id: string
  parentId: string | null
  sortOrder: number
}

export interface ApiCollectionRecord {
  id: string
  name: string
  parentId: string | null
  createdAt: number
  sortOrder?: number
}

export interface ApiRequestRecord {
  id: string
  collectionId: string | null
  name: string
  method: string
  url: string
  headers: string // JSON: { key, value, enabled, description }[]
  params: string // JSON: { key, value, enabled, description }[]
  bodyType: "none" | "form-data" | "x-www-form-urlencoded" | "raw" | "binary"
  bodyContent: string // text, JSON, or form fields JSON
  rawType?: "json" | "text" | "html" | "xml" | "javascript"
  authType: "none" | "bearer" | "basic" | "apiKey"
  authConfig: string // JSON
  tests: string // test assertion code / script
  preRequest?: string
  sortOrder?: number
  updatedAt: number
}

export interface ApiHistoryRecord {
  id: number
  method: string
  url: string
  status: number
  statusText: string
  durationMs: number
  sizeBytes: number
  requestData: string // JSON snapshot of request
  responsePreview?: string
  createdAt: number
}

export interface ApiEnvironmentRecord {
  id: string
  name: string
  variables: string // JSON: { key, value, enabled }[]
  isActive: boolean
}

/** A saved automation script that composes requests with `use()` and `queue()`. */
export interface ApiScriptRecord {
  id: string
  name: string
  code: string
  sortOrder?: number
  updatedAt: number
}

export interface ApiScriptRunConfig {
  code: string
  envVariables?: Record<string, string>
}

/** One request executed by a script. */
export interface ApiScriptCall {
  requestId: string
  name: string
  method: string
  url: string
  status: number
  durationMs: number
  passed: boolean
  error?: string
}

export type ApiScriptEvent =
  | { runId: string; type: "log"; level: "log" | "info" | "warn" | "error"; text: string }
  | { runId: string; type: "call"; call: ApiScriptCall }

export interface ApiScriptResult {
  ok: boolean
  error?: string
  cancelled: boolean
  durationMs: number
  calls: ApiScriptCall[]
  envUpdates: Record<string, string | null>
}
