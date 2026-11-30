import { interpolate, type KV, type RequestDraft } from "@/pages/postman/lib/model"

type FormField = { key: string; value: string; file?: boolean }
type Body = { type: "none" } | { type: "raw"; text: string } | { type: "urlencoded"; fields: [string, string][] } | { type: "form"; fields: FormField[] }

export interface NormalizedRequest {
  method: string
  url: string
  headers: [string, string][]
  body: Body
}

export const SNIPPET_LANGUAGES = [
  { id: "curl", label: "cURL", editor: "shell" },
  { id: "fetch", label: "JavaScript - fetch", editor: "javascript" },
  { id: "axios", label: "JavaScript - axios", editor: "javascript" },
  { id: "python", label: "Python - requests", editor: "python" },
  { id: "http", label: "HTTP", editor: "plaintext" }
] as const

export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number]["id"]

const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))

const RAW_CONTENT_TYPE: Record<RequestDraft["rawType"], string> = { json: "application/json", text: "text/plain", html: "text/html", xml: "application/xml", javascript: "application/javascript" }

/** Resolves auth, body content-type and (optionally) environment variables into a plain request. */
export function normalizeRequest(draft: RequestDraft, vars: Record<string, string> = {}): NormalizedRequest {
  const v = (text: string) => interpolate(text, vars)
  const enabled = (list: KV[]) => list.filter((row) => row.enabled && row.key).map((row) => [v(row.key), v(row.value)] as [string, string])
  const headers = enabled(draft.headers)
  const has = (name: string) => headers.some(([key]) => key.toLowerCase() === name.toLowerCase())
  let url = v(draft.url.trim())
  if (draft.authType === "bearer" && draft.auth.token) headers.push(["Authorization", `Bearer ${v(draft.auth.token)}`])
  if (draft.authType === "basic" && draft.auth.username) headers.push(["Authorization", `Basic ${base64(`${v(draft.auth.username)}:${v(draft.auth.password)}`)}`])
  if (draft.authType === "apiKey" && draft.auth.apiKeyName && draft.auth.apiKeyValue) {
    if (draft.auth.apiKeyLocation === "query") url += `${url.includes("?") ? "&" : "?"}${encodeURIComponent(v(draft.auth.apiKeyName))}=${encodeURIComponent(v(draft.auth.apiKeyValue))}`
    else headers.push([v(draft.auth.apiKeyName), v(draft.auth.apiKeyValue)])
  }
  let body: Body = { type: "none" }
  if (draft.method !== "GET" && draft.method !== "HEAD") {
    if (draft.bodyType === "raw" && draft.bodyRaw) {
      body = { type: "raw", text: v(draft.bodyRaw) }
      if (!has("Content-Type")) headers.push(["Content-Type", RAW_CONTENT_TYPE[draft.rawType]])
    } else if (draft.bodyType === "x-www-form-urlencoded") {
      body = { type: "urlencoded", fields: enabled(draft.bodyForm) }
      if (!has("Content-Type")) headers.push(["Content-Type", "application/x-www-form-urlencoded"])
    } else if (draft.bodyType === "form-data") body = { type: "form", fields: draft.bodyForm.filter((row) => row.enabled && row.key).map((row) => (row.type === "file" ? { key: v(row.key), value: row.value, file: true } : { key: v(row.key), value: v(row.value) })) }
  }
  return { method: draft.method, url, headers, body }
}

const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`
const js = (value: unknown) => JSON.stringify(value)
const py = (text: string) => JSON.stringify(text)
const encodeForm = (fields: [string, string][]) => fields.map(([k, val]) => `${encodeURIComponent(k)}=${encodeURIComponent(val)}`).join("&")

/** Same shape as Chrome's "Copy as cURL": URL first, short flags, and no -X when the method is implied by the body. */
function curl(req: NormalizedRequest) {
  const hasBody = req.body.type !== "none"
  const impliedMethod = (req.method === "GET" && !hasBody) || (req.method === "POST" && hasBody)
  const lines = [`curl ${shellQuote(req.url)}`]
  if (req.method === "HEAD") lines.push("-I")
  else if (!impliedMethod) lines.push(`-X ${req.method}`)
  for (const [key, value] of req.headers) lines.push(`-H ${shellQuote(`${key}: ${value}`)}`)
  if (req.body.type === "raw") lines.push(`--data-raw ${shellQuote(req.body.text)}`)
  if (req.body.type === "urlencoded") lines.push(`--data-raw ${shellQuote(encodeForm(req.body.fields))}`)
  if (req.body.type === "form") for (const field of req.body.fields) lines.push(`-F ${shellQuote(field.file ? `${field.key}=@"${field.value}"` : `${field.key}=${field.value}`)}`)
  return lines.join(" \\\n  ")
}

function fetchSnippet(req: NormalizedRequest) {
  const out: string[] = []
  if (req.body.type === "form") {
    out.push("const formData = new FormData()")
    for (const field of req.body.fields) out.push(field.file ? `formData.append(${js(field.key)}, fileInput.files[0]) // ${field.value}` : `formData.append(${js(field.key)}, ${js(field.value)})`)
    out.push("")
  }
  const body = req.body.type === "raw" ? js(req.body.text) : req.body.type === "urlencoded" ? js(encodeForm(req.body.fields)) : req.body.type === "form" ? "formData" : null
  out.push(`const response = await fetch(${js(req.url)}, {`, `  method: ${js(req.method)},`)
  if (req.headers.length) out.push(`  headers: ${JSON.stringify(Object.fromEntries(req.headers), null, 2).replace(/\n/g, "\n  ")},`)
  if (body) out.push(`  body: ${body},`)
  out.push("  redirect: \"follow\"", "})", "", "console.log(response.status, await response.text())")
  return out.join("\n")
}

function axiosSnippet(req: NormalizedRequest) {
  const out = ['import axios from "axios"', ""]
  if (req.body.type === "form") {
    out.push("const data = new FormData()")
    for (const field of req.body.fields) out.push(field.file ? `data.append(${js(field.key)}, fileInput.files[0]) // ${field.value}` : `data.append(${js(field.key)}, ${js(field.value)})`)
    out.push("")
  }
  out.push("const response = await axios.request({", `  method: ${js(req.method.toLowerCase())},`, `  url: ${js(req.url)},`)
  if (req.headers.length) out.push(`  headers: ${JSON.stringify(Object.fromEntries(req.headers), null, 2).replace(/\n/g, "\n  ")},`)
  if (req.body.type === "raw") {
    let data = js(req.body.text)
    try { data = JSON.stringify(JSON.parse(req.body.text), null, 2).replace(/\n/g, "\n  ") } catch { /* keep as string */ }
    out.push(`  data: ${data},`)
  }
  if (req.body.type === "urlencoded") out.push(`  data: new URLSearchParams(${JSON.stringify(Object.fromEntries(req.body.fields))}),`)
  if (req.body.type === "form") out.push("  data,")
  out.push("})", "", "console.log(response.status, response.data)")
  return out.join("\n")
}

function pythonSnippet(req: NormalizedRequest) {
  const out = ["import requests", "", `url = ${py(req.url)}`]
  const args = ["url"]
  if (req.headers.length) {
    out.push(`headers = {${req.headers.map(([k, val]) => `\n    ${py(k)}: ${py(val)}`).join(",")}\n}`)
    args.push("headers=headers")
  }
  if (req.body.type === "raw") {
    out.push(`payload = ${py(req.body.text)}`)
    args.push("data=payload.encode(\"utf-8\")")
  }
  if (req.body.type === "urlencoded") {
    out.push(`payload = {${req.body.fields.map(([k, val]) => `\n    ${py(k)}: ${py(val)}`).join(",")}\n}`)
    args.push("data=payload")
  }
  if (req.body.type === "form") {
    out.push(`files = [${req.body.fields.map((field) => `\n    (${py(field.key)}, ${field.file ? `(${py(field.value.split(/[\\/]/).pop() ?? "file")}, open(${py(field.value)}, "rb"))` : `(None, ${py(field.value)})`})`).join(",")}\n]`)
    args.push("files=files")
  }
  out.push("", `response = requests.request(${py(req.method)}, ${args.join(", ")})`, "print(response.status_code, response.text)")
  return out.join("\n")
}

function httpSnippet(req: NormalizedRequest) {
  let target = req.url
  let host = ""
  try {
    const parsed = new URL(req.url)
    target = `${parsed.pathname}${parsed.search}`
    host = parsed.host
  } catch { /* keep the raw URL as request target */ }
  const lines = [`${req.method} ${target} HTTP/1.1`]
  if (host) lines.push(`Host: ${host}`)
  for (const [key, value] of req.headers) lines.push(`${key}: ${value}`)
  const body = req.body.type === "raw" ? req.body.text : req.body.type === "urlencoded" ? encodeForm(req.body.fields) : req.body.type === "form" ? req.body.fields.map((field) => (field.file ? `--boundary\nContent-Disposition: form-data; name="${field.key}"; filename="${field.value.split(/[\\/]/).pop()}"\n\n< ${field.value}` : `--boundary\nContent-Disposition: form-data; name="${field.key}"\n\n${field.value}`)).join("\n") + "\n--boundary--" : ""
  return body ? `${lines.join("\n")}\n\n${body}` : lines.join("\n")
}

export function generateSnippet(language: SnippetLanguage, req: NormalizedRequest): string {
  return { curl, fetch: fetchSnippet, axios: axiosSnippet, python: pythonSnippet, http: httpSnippet }[language](req)
}
