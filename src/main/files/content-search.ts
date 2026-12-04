import { generalSettings, parseIgnoredPatterns } from "@main/settings/settings"
import type { ContentMatch, ContentSearchOptions, ContentSearchResult } from "@vessel/type"
import { CONTENT_SEARCH_DEFAULT_LIMIT, CONTENT_SEARCH_MAX_LIMIT } from "@vessel/type"
import { rgPath } from "@vscode/ripgrep"
import { BrowserWindow, dialog, type WebContents } from "electron"
import { spawn, type ChildProcess } from "node:child_process"
import { realpath, stat } from "node:fs/promises"
import { dirname, isAbsolute, relative, resolve, sep } from "node:path"

/** Apply ripgrep's normal ignore/glob rules before passing explicit files, which otherwise bypass them. */
async function filterScopedFiles(root: string, files: string[], args: string[], signal?: AbortSignal): Promise<Set<string>> {
  if (!files.length) return new Set()
  return new Promise((resolveFiles, reject) => {
    const child = spawn(rgPath.replace(/app\.asar([/\\])/, "app.asar.unpacked$1"), [...args.slice(1), "--files", "--null", "--", ...new Set(files.map((file) => dirname(file)))], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    const wanted = new Set(files)
    const allowed = new Set<string>()
    let pending = "", stderr = "", timedOut = false
    const abort = () => child.kill()
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
    const timer = setTimeout(() => { timedOut = true; child.kill() }, 30000)
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort) }
    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stderr.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(0, 4096) })
    child.stdout.on("data", (chunk: string) => {
      pending += chunk
      let end: number
      while ((end = pending.indexOf("\0")) >= 0) {
        const file = relative(root, resolve(root, pending.slice(0, end)))
        pending = pending.slice(end + 1)
        if (wanted.has(file)) allowed.add(file)
      }
    })
    child.once("error", (error) => { cleanup(); reject(error) })
    child.once("close", (code) => {
      cleanup()
      if (signal?.aborted) reject(new Error("搜索已取消"))
      else if (timedOut) reject(new Error("搜索超过 30 秒，请缩小范围"))
      else if (code !== 0 && code !== 1) reject(new Error(stderr.trim() || "搜索范围读取失败"))
      else resolveFiles(allowed)
    })
  })
}

/** Performs the search content operation. */
export async function searchContent(options: ContentSearchOptions, signal?: AbortSignal, onProgress?: (matches: ContentMatch[]) => void): Promise<ContentSearchResult> {
  if (!options || typeof options.root !== "string" || !isAbsolute(options.root) || typeof options.query !== "string" || options.query.length > 4096) throw new Error("搜索参数无效")
  if (signal?.aborted) throw new Error("搜索已取消")
  const limit = options.maxResults ?? CONTENT_SEARCH_DEFAULT_LIMIT
  if (!Number.isInteger(limit) || limit < 1 || limit > CONTENT_SEARCH_MAX_LIMIT) throw new Error("搜索结果上限无效")
  const root = await realpath(options.root)
  if (!(await stat(root)).isDirectory()) throw new Error("搜索范围必须是文件夹")
  if (options.paths !== undefined && (!Array.isArray(options.paths) || options.paths.length > 100 || options.paths.some((path) => typeof path !== "string" || !path.trim() || path.length > 4096))) throw new Error("搜索范围无效")
  const paths: string[] = []
  const files = new Set<string>()
  for (const value of options.paths ?? []) {
    const path = await realpath(resolve(root, value.trim()))
    const local = relative(root, path)
    if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error("搜索范围必须位于当前项目内")
    const info = await stat(path)
    if (!info.isFile() && !info.isDirectory()) throw new Error("搜索范围必须是文件或文件夹")
    paths.push(local || ".")
    if (info.isFile()) files.add(local)
  }
  const targets = [...new Set(paths)].filter((path, _index, all) => !all.some((parent) => parent !== path && (parent === "." || path.startsWith(`${parent}${sep}`))))
  if (!options.query) return { matches: [], truncated: false }
  const args = ["--json", "--no-config", "--hidden", "--glob", "!**/.git/**", "--color", "never"]
  if (!options.includeIgnored) {
    for (const pattern of parseIgnoredPatterns(generalSettings().ignoredFiles)) {
      args.push("--glob", `!${pattern}/**`, "--glob", `!${pattern}`)
    }
  }
  if (!options.caseSensitive) args.push("--ignore-case")
  if (!options.regex) args.push("--fixed-strings")
  if (options.wholeWord) args.push("--word-regexp")
  if (options.includeIgnored) args.push("--no-ignore")
  for (const [key, exclude] of [
    ["include", false],
    ["exclude", true]
  ] as const) {
    const value = options[key]
    if (value !== undefined && (typeof value !== "string" || value.length > 4096)) throw new Error("文件过滤无效")
    for (const glob of value
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean) ?? [])
      args.push("--glob", `${exclude ? "!" : ""}${glob}`)
  }
  const allowedFiles = await filterScopedFiles(root, targets.filter((path) => files.has(path)), args, signal)
  const searchTargets = targets.filter((path) => !files.has(path) || allowedFiles.has(path))
  if (targets.length && !searchTargets.length) return { matches: [], truncated: false }
  if (signal?.aborted) throw new Error("搜索已取消")
  args.push("--", options.query, ...(searchTargets.length ? searchTargets : ["."]))
  return new Promise((resolveResult, reject) => {
    const child: ChildProcess = spawn(rgPath.replace(/app\.asar([/\\])/, "app.asar.unpacked$1"), args, { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    const matches: ContentMatch[] = []
    let truncated = false
    let sent = 0
    let batchTimer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      clearTimeout(batchTimer)
      batchTimer = undefined
      if (!signal?.aborted && onProgress && sent < matches.length) {
        const batch = matches.slice(sent)
        sent = matches.length
        onProgress(batch)
      }
    }
    let pending = "",
      stderr = ""

    /** Aborts abort. */
    const abort = () => child.kill()
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()

    /** Performs the cleanup operation. */
    const cleanup = () => {
      clearTimeout(batchTimer)
      signal?.removeEventListener("abort", abort)
    }
    child.stdout!.setEncoding("utf8")
    child.stderr!.setEncoding("utf8")
    child.stderr!.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(0, 4096)
    })
    child.stdout!.on("data", (chunk: string) => {
      if (signal?.aborted || truncated) return
      pending += chunk
      let newline: number
      while ((newline = pending.indexOf("\n")) >= 0) {
        const raw = pending.slice(0, newline)
        pending = pending.slice(newline + 1)
        try {
          const entry = JSON.parse(raw)
          if (entry.type !== "match" || !entry.data.path.text || !entry.data.lines.text) continue
          const data = entry.data,
            text = data.lines.text.replace(/\r?\n$/, "")
          const bytes = Buffer.from(text)
          let byteOffset = 0, textOffset = 0
          for (const match of data.submatches as { start: number; end: number }[]) {
            // Read one extra occurrence before declaring truncation: an exact-limit result is complete.
            if (matches.length === limit) { truncated = true; child.kill(); return }
            const start = textOffset + bytes.subarray(byteOffset, match.start).toString("utf8").length
            const end = start + bytes.subarray(match.start, match.end).toString("utf8").length
            byteOffset = match.end
            textOffset = end
            const previewStart = Math.max(0, start - 120)
            const previewEnd = Math.min(text.length, end + 240)
            matches.push({
              path: resolve(root, data.path.text),
              relativePath: data.path.text.replace(/^\.\//, ""),
              line: data.line_number,
              column: start + 1,
              text: text.slice(previewStart, previewEnd),
              ranges: [{ start: start - previewStart, end: end - previewStart }]
            })
            if (onProgress) {
              if (matches.length - sent >= 1000) flush()
              else batchTimer ??= setTimeout(flush, 50)
            }
            if (signal?.aborted) return
          }
        } catch {
          /* Ignore non-match or malformed records. */
        }
      }
    })
    child.once("error", (error) => {
      cleanup()
      reject(error)
    })
    child.once("close", (code) => {
      cleanup()
      if (signal?.aborted) reject(new Error("搜索已取消"))
      else if (!truncated && code !== 0 && code !== 1) reject(new Error(stderr.trim() || "搜索引擎退出异常"))
      else { flush(); resolveResult({ matches, truncated }) }
    })
  })
}

/** Registers content search. */
export function registerContentSearch(host: WebContents) {
  let active: AbortController | undefined
  host.ipc.handle("search:content", async (_event, options: ContentSearchOptions) => {
    active?.abort()
    const controller = new AbortController()
    active = controller
    try {
      const streaming = typeof options.requestId === "string"
      const result = await searchContent(options, controller.signal, streaming ? matches => {
        if (active === controller && !controller.signal.aborted && !host.isDestroyed()) host.send("search:progress", { requestId: options.requestId, matches })
      } : undefined)
      return streaming ? { ...result, matches: [] } : result
    } finally {
      if (active === controller) active = undefined
    }
  })
  host.ipc.on("search:cancel", () => active?.abort())
  host.once("destroyed", () => active?.abort())
  host.ipc.handle("search:pick-folder", async () => {
    const owner = BrowserWindow.fromWebContents(host)
    const options = { title: "选择搜索文件夹", properties: ["openDirectory"] as "openDirectory"[] }
    const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
}
