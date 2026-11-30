import type { ApiRequestRecord } from "@vessel/type"

type Row = { key?: string; enabled?: boolean }
const rows = (text: string | undefined): string[] => { try { const list = JSON.parse(text || "[]") as Row[]; return Array.isArray(list) ? list.map((row) => row.key ?? "").filter(Boolean) : [] } catch { return [] } }
const unique = (list: string[]) => [...new Set(list.filter(Boolean))]

export type ScriptContext =
  | { kind: "request"; prefix: string }
  | { kind: "keys"; method: "params" | "headers" | "body"; target: string; typed: string }

/** What the cursor is inside: the quoted argument of `use('…')`, or a key position of `.params({ … })` / `.headers` / `.body`. */
export function scriptContextAt(before: string): ScriptContext | null {
  const request = /use\(\s*(['"`])([^'"`]*)$/.exec(before)
  if (request) return { kind: "request", prefix: request[2] }
  const open = /\.(params|headers|body)\(\s*\{([^{}]*)$/.exec(before)
  if (!open) return null
  const inside = open[2]
  const typed = /(?:^|,)\s*(['"]?[\w$.-]*)$/.exec(inside)
  if (!typed) return null
  const use = [...before.slice(0, open.index).matchAll(/use\(\s*(['"`])([^'"`]+)\1\s*\)/g)].at(-1)
  if (!use) return null
  return { kind: "keys", method: open[1] as "params" | "headers" | "body", target: use[2], typed: typed[1].replace(/^['"]/, "") }
}

export const findRequestByKey = (requests: ApiRequestRecord[], key: string) => requests.find((item) => item.id === key) ?? requests.find((item) => item.name === key)

/** Names a script is likely to pass to a request, grouped by how `params()` will apply them. */
export function requestHints(request: ApiRequestRecord) {
  const query = unique([...rows(request.params), ...(request.url.split("?")[1]?.split("#")[0].split("&").map((pair) => decodeURIComponent(pair.split("=")[0] ?? "")) ?? [])])
  const placeholders = unique([...[request.url, request.headers, request.params, request.bodyContent, request.authConfig].join("\n").matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((match) => match[1]))
  const form = request.bodyType === "form-data" || request.bodyType === "x-www-form-urlencoded" ? rows(request.bodyContent) : []
  let body: string[] = []
  if (request.bodyType === "raw" && (request.rawType ?? "json") === "json") {
    try { const value = JSON.parse(request.bodyContent) as unknown; if (value && typeof value === "object" && !Array.isArray(value)) body = Object.keys(value) } catch { /* Not an object body. */ }
  }
  return { query, placeholders, form, body, headers: rows(request.headers) }
}

/** Key suggestions with a short note about where each name will be applied. */
export function keySuggestions(request: ApiRequestRecord, method: "params" | "headers" | "body"): { key: string; note: string }[] {
  const hints = requestHints(request)
  if (method === "headers") return hints.headers.map((key) => ({ key, note: "请求头" }))
  if (method === "body") return hints.body.map((key) => ({ key, note: "JSON 字段" }))
  const seen = new Set<string>()
  const out: { key: string; note: string }[] = []
  for (const [list, note] of [[hints.placeholders, "占位符 {{}}"], [hints.query, "Query 参数"], [hints.form, "表单字段"], [hints.body, "JSON 字段"]] as const) {
    for (const key of list) if (!seen.has(key)) { seen.add(key); out.push({ key, note }) }
  }
  return out
}
