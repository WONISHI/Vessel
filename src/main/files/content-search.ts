import { generalSettings, parseIgnoredPatterns } from "@main/settings/settings"
import type { ContentMatch, ContentSearchOptions, ContentSearchResult } from "@vessel/type"
import { CONTENT_SEARCH_DEFAULT_LIMIT, CONTENT_SEARCH_MAX_LIMIT } from "@vessel/type"
import { rgPath } from "@vscode/ripgrep"
import { BrowserWindow, dialog, type WebContents } from "electron"
import { spawn, type ChildProcess } from "node:child_process"
import { readdir, realpath, stat } from "node:fs/promises"
import { isAbsolute, relative, resolve, sep } from "node:path"
import { searchGlobPatterns } from "../../shared/content-search-patterns"

/** Keep rg rooted at the workspace: --no-ignore-parent with a child search root would
 * drop the workspace .gitignore and accidentally search nested node_modules.
 * Negative globs prune unrelated siblings without overriding ignore rules as positive scope globs do.
 * A very wide directory falls back to filtering streamed matches instead of exceeding OS argv limits.
 */
async function scopeExcludes(root: string, targets: string[], signal?: AbortSignal, budget = 24000): Promise<string[]> {
  if (!targets.length || targets.includes(".")) return []
  const pending = [""]
  const globs: string[] = []
  let size = 0
  while (pending.length) {
    if (signal?.aborted) throw new Error("搜索已取消")
    const parent = pending.pop()!
    for (const entry of await readdir(resolve(root, parent), { withFileTypes: true })) {
      const path = parent ? `${parent}${sep}${entry.name}` : entry.name
      if (targets.includes(path)) continue
      if (targets.some(target => target.startsWith(`${path}${sep}`))) { pending.push(path); continue }
      const escaped = path.split(sep).join("/").replace(/[\\*?{}[\]!]/g, "\\$&")
      const glob = `!/${escaped}`
      size += glob.length * 2 + 20
      if (size > budget) return []
      globs.push(glob, `${glob}/**`)
    }
  }
  return globs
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
  if (options.openFiles !== undefined && (!Array.isArray(options.openFiles) || options.openFiles.length > 1000 || options.openFiles.some(path => typeof path !== "string" || path.length > 4096))) throw new Error("打开的搜索文件无效")
  const paths: string[] = []
  for (const value of options.paths ?? []) {
    const path = await realpath(resolve(root, value.trim()))
    const local = relative(root, path)
    if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error("搜索范围必须位于当前项目内")
    const info = await stat(path)
    if (!info.isFile() && !info.isDirectory()) throw new Error("搜索范围必须是文件或文件夹")
    paths.push(local || ".")
  }
  const targets = [...new Set(paths)].filter((path, _index, all) => !all.some((parent) => parent !== path && (parent === "." || path.startsWith(`${parent}${sep}`))))
  if (!options.query) return { matches: [], truncated: false }
  // Match VS Code's defaults: workspace-local ignores only, follow symlinks, CRLF-aware anchors.
  // Disabling excludes must disable .git as well; an unconditional glob silently lost results.
  const args = ["--json", "--no-config", "--hidden", "--no-require-git", "--no-ignore-parent", "--no-ignore-global", "--follow", "--crlf", "--color", "never"]
  const ignoredGlobs: string[] = []
  if (!options.includeIgnored) {
    ignoredGlobs.push("!**/.git/**")
    for (const pattern of parseIgnoredPatterns(generalSettings().ignoredFiles)) {
      ignoredGlobs.push(...searchGlobPatterns(pattern).map(glob => `!${glob}`))
    }
  }
  if (!options.caseSensitive) args.push("--ignore-case")
  let searchPattern = options.query
  if (options.wholeWord) {
    // VS Code adds boundaries only at word endpoints; rg -w also constrains punctuation
    // and Unicode letters, producing different counts for searches such as .foo or 中文.
    if (!options.regex) searchPattern = searchPattern.replace(/[\\{}*+?.()|[\]^$]/g, "\\$&")
    if (!/\B/.test(searchPattern.charAt(0))) searchPattern = `\\b${searchPattern}`
    if (!/\B/.test(searchPattern.charAt(searchPattern.length - 1))) searchPattern += "\\b"
    args.push("--engine", "auto", "--regexp", searchPattern)
  } else if (options.regex) args.push("--engine", "auto")
  else args.push("--fixed-strings")
  if (options.includeIgnored) args.push("--no-ignore")
  for (const [key, exclude] of [
    ["include", false],
    ["exclude", true]
  ] as const) {
    const value = options[key]
    if (value !== undefined && (typeof value !== "string" || value.length > 4096)) throw new Error("文件过滤无效")
    for (const glob of searchGlobPatterns(value))
      args.push("--glob", `${exclude ? "!" : ""}${glob.startsWith("**/") ? glob : `/${glob}`}`)
  }
  // All excludes must come after includes; rg gives later globs precedence.
  for (const glob of ignoredGlobs) args.push("--glob", glob)
  const scopeBudget = Math.max(0, 24000 - args.reduce((size, arg) => size + arg.length + 3, 0))
  for (const glob of await scopeExcludes(root, targets, signal, scopeBudget)) args.push("--glob", glob)
  if (signal?.aborted) throw new Error("搜索已取消")
  const queryStart = args.length
  args.push("--", ...(options.wholeWord ? [] : [searchPattern]), ".")
  // Evicted editors still have open tabs. Give those files the same independent
  // per-file budgets as VS Code's open models without recreating Monaco editors.
  const opened: ContentMatch[] = []
  const covered = new Set<string>()
  let openLimitHit = false
  for (const value of new Set(options.openFiles ?? [])) {
    if (signal?.aborted) throw new Error("搜索已取消")
    if (!isAbsolute(value)) continue // Workbench and Git Graph tabs have virtual paths.
    let path: string
    try { path = await realpath(value) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue
      throw error
    }
    const local = relative(root, path)
    if (!local || local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local) || covered.has(path)) continue
    if (!(await stat(path)).isFile()) continue
    if (targets.length && !targets.some(target => target === "." || local === target || local.startsWith(`${target}${sep}`))) continue
    // Explicit rg files bypass --glob as well as .gitignore. Search from the
    // root with negative scope globs instead, so query excludes still apply.
    const fileArgs = [...args.slice(0, queryStart), "--no-ignore"]
    const budget = Math.max(0, 24000 - fileArgs.reduce((size, arg) => size + arg.length + 3, 0))
    for (const glob of await scopeExcludes(root, [local], signal, budget)) fileArgs.push("--glob", glob)
    fileArgs.push(...args.slice(queryStart))
    const file = await runContentSearch(root, [local], fileArgs, limit, signal, onProgress)
    covered.add(path)
    for (const match of file.matches) opened.push(match)
    if (file.truncated) { openLimitHit = true; break }
  }
  const disk = await runContentSearch(root, targets, args, limit, signal, onProgress ? batch => {
    const fresh = batch.filter(match => !covered.has(match.path))
    if (fresh.length) onProgress(fresh)
  } : undefined)
  return covered.size ? { matches: [...opened, ...disk.matches.filter(match => !covered.has(match.path))], truncated: openLimitHit || disk.truncated } : disk
}

/** Shared streaming decoder for disk and open-tab searches. */
function runContentSearch(root: string, targets: string[], args: string[], limit: number, signal?: AbortSignal, onProgress?: (matches: ContentMatch[]) => void): Promise<ContentSearchResult> {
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
          const data = entry.data
          const localPath = relative(root, resolve(root, data.path.text))
          if (targets.length && !targets.some(target => target === "." || localPath === target || localPath.startsWith(`${target}${sep}`))) continue
          const text = data.lines.text.replace(/\r?\n$/, "")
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
