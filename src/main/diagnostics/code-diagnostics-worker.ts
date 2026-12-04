import { resolveCodeDefinitions } from "./resolve-code-definitions"
import type { CodeDiagnostic, ProjectDiagnosticsRequest, ProjectLanguageRequest } from "@vessel/type"
import { dirname, join, resolve } from "node:path"
import { parentPort } from "node:worker_threads"
import ts from "typescript"
import { cachedProjectConfiguration, invalidateProjectConfigurations } from "./project-configuration-cache"

/** The worker uses the real project filesystem; Monaco's browser worker cannot read node_modules. */
export function diagnoseCode(path: string, content: string): CodeDiagnostic[] {
  const { options, projectFiles } = cachedProjectConfiguration(`code:${path}`, system => prepareCodeConfiguration(path, system))
  const key = JSON.stringify([projectFiles, options])
  // 原实现每次输入后重新 createProgram，重复解析整个依赖图；同一配置改用增量语言服务。
  // 根文件列表/编译选项变化必须重建，替换前 dispose；只保留一个会话以控制 Worker 堆内存。
  if (codeSession?.key !== key) {
    codeSession?.service.dispose()
    codeSession = { key, ...createCodeSession(projectFiles, options) }
  }
  codeSession.update(path, content)
  const program = codeSession.service.getProgram()!
  const source = program.getSourceFile(path)
  if (!source) return []
  return [...codeSession.service.getSyntacticDiagnostics(path), ...codeSession.service.getSemanticDiagnostics(path)].map((diagnostic) => {
    const start = source.getLineAndCharacterOfPosition(diagnostic.start || 0)
    const end = source.getLineAndCharacterOfPosition(Math.min(source.text.length, (diagnostic.start || 0) + (diagnostic.length || 1)))
    return {
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      code: diagnostic.code,
      severity: diagnostic.category === ts.DiagnosticCategory.Error ? "error" : diagnostic.category === ts.DiagnosticCategory.Warning ? "warning" : "info",
      startLineNumber: start.line + 1,
      startColumn: start.character + 1,
      endLineNumber: end.line + 1,
      endColumn: end.character + 1
    }
  })
}
function prepareCodeConfiguration(path: string, system: typeof ts.sys) {
  const configPath = ts.findConfigFile(dirname(path), system.fileExists) || ts.findConfigFile(dirname(path), system.fileExists, "jsconfig.json")
  let options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    allowJs: true,
    noEmit: true,
    skipLibCheck: true
  }
  let projectFiles = [path]
  if (configPath) {
    const config = ts.readConfigFile(configPath, system.readFile)
    if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"))
    let effectiveConfig = config.config
    let effectiveConfigPath = configPath
    if (Array.isArray(config.config?.references)) {
      for (const ref of config.config.references) {
        const refRaw = typeof ref === "string" ? ref : ref?.path
        if (!refRaw) continue
        const candidate = resolve(dirname(configPath), refRaw.endsWith(".json") ? refRaw : join(refRaw, "tsconfig.json"))
        if (system.fileExists(candidate)) {
          const subConfig = ts.readConfigFile(candidate, system.readFile)
          if (!subConfig.error && subConfig.config) {
            const parsedSub = ts.parseJsonConfigFileContent(subConfig.config, system, dirname(candidate), undefined, candidate)
            if (parsedSub.fileNames.some((f) => resolve(f) === resolve(path))) {
              effectiveConfig = subConfig.config
              effectiveConfigPath = candidate
              break
            }
          }
        }
      }
    }
    const parsed = ts.parseJsonConfigFileContent(effectiveConfig, system, dirname(effectiveConfigPath), undefined, effectiveConfigPath)
    const errors = parsed.errors.filter((error) => error.code !== 18003)
    if (errors.length) throw new Error(errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n")).join("\n"))
    options = { ...parsed.options, noEmit: true }
    projectFiles = [...new Set([...parsed.fileNames, path])]
  }
  return { options, projectFiles }
}

let codeSession: ({ key: string } & ReturnType<typeof createCodeSession>) | undefined
function createCodeSession(projectFiles: string[], options: ts.CompilerOptions) {
  let currentPath = "", currentContent = "", revision = 0
  const snapshots = new Map<string, { version: string; snapshot: ts.IScriptSnapshot }>()
  // 当前目标以请求版本区分未保存缓冲区；其他文件以磁盘 mtime 失效。
  // 切换目标后旧目标恢复磁盘版本，不能把上一份请求的临时缓冲区当作永久磁盘快照。
  const version = (file: string) => file === currentPath ? `draft:${revision}` : `disk:${ts.sys.getModifiedTime?.(file)?.getTime()}`
  const host: ts.LanguageServiceHost = {
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCompilationSettings: () => options,
    getScriptFileNames: () => projectFiles,
    getScriptVersion: version,
    getProjectVersion: () => String(revision),
    getCurrentDirectory: () => process.cwd(),
    getDefaultLibFileName: options => ts.getDefaultLibFilePath(options),
    getScriptSnapshot(file) {
      const stamp = version(file), cached = snapshots.get(file)
      if (cached?.version === stamp) return cached.snapshot
      const source = file === currentPath ? currentContent : ts.sys.readFile(file)
      if (source === undefined) { snapshots.delete(file); return undefined }
      const snapshot = ts.ScriptSnapshot.fromString(source)
      snapshots.set(file, { version: stamp, snapshot })
      return snapshot
    }
  }
  return { service: ts.createLanguageService(host), update(path: string, content: string) { currentPath = path; currentContent = content; revision++ } }
}

parentPort?.on("message", async ({ id, path, content, kind, offset, request, language }: { id: number; path: string; content: string; kind?: string; offset?: number; request?: ProjectDiagnosticsRequest; language?: ProjectLanguageRequest }) => {
  try {
    if (kind === "invalidate") { invalidateProjectConfigurations(); return }
    if (kind === "definitions") {
      parentPort!.postMessage({ id, definitions: resolveCodeDefinitions({ path, content, offset: offset! }) })
      return
    }
    if (kind === "language" && language) {
      const { queryProjectLanguage } = await import("./project-language-features")
      parentPort!.postMessage({ id, language: queryProjectLanguage(language), memory: { heapUsed: process.memoryUsage().heapUsed } })
      return
    }
    if (kind === "project" && request) {
      const { diagnoseProject } = await import("./project-code-diagnostics")
      const project = diagnoseProject(request)
      parentPort!.postMessage({ id, project, memory: { heapUsed: process.memoryUsage().heapUsed } })
      return
    }
    const diagnostics = diagnoseCode(path, content)
    parentPort!.postMessage({ id, diagnostics, memory: { heapUsed: process.memoryUsage().heapUsed } })
  } catch (error) {
    parentPort!.postMessage({ id, error: String(error) })
  }
})
