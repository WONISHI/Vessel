import type { CodeDiagnostic, ProjectDiagnosticsRequest, ProjectDiagnosticsResult } from "@vessel/type"
import { proxyCreateProgram } from "@volar/typescript/lib/node/proxyCreateProgram"
import { createParsedCommandLine, getDefaultCompilerOptions } from "@vue/language-core"
import { cachedProjectConfiguration } from "./project-configuration-cache"
import { statSync } from "node:fs"
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path"
import ts from "typescript"
import { canonicalSourcePath as canonical, createProjectVuePlugin, projectLanguageService, releaseProjectLanguageService } from "./project-language-service"

const sourceExtensions = [".ts", ".tsx", ".mts", ".cts", ".vue"]
const configNames = ["tsconfig.json", "tsconfig.*.json", "jsconfig.json"]
const ignored = ["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".nuxt", ".output"].map(name => `**/${name}/**`)
const contains = (root: string, path: string) => {
  const offset = relative(root, path)
  return !isAbsolute(offset) && offset !== ".." && !offset.startsWith(`..${sep}`)
}
const configMessage = (diagnostic: ts.Diagnostic) => `TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`
const extraExtensions: ts.FileExtensionInfo[] = [{ extension: ".vue", isMixedContent: true, scriptKind: ts.ScriptKind.Deferred }]

// Project configuration is read as data. Only Vessel's bundled language plugin runs.
function readVueConfig(path: string, readFile = ts.sys.readFile) {
  const text = readFile(path)
  if (text === undefined) return undefined
  const { config, error } = ts.parseConfigFileTextToJson(path, text)
  if (error || !config?.vueCompilerOptions) return text
  delete config.vueCompilerOptions.plugins
  return JSON.stringify(config)
}

function toCodeDiagnostic(diagnostic: ts.DiagnosticWithLocation, original?: string): CodeDiagnostic {
  const { file, start, length, category, code } = diagnostic
  const source = original === undefined ? file : { text: original }
  const from = ts.getLineAndCharacterOfPosition(source as ts.SourceFileLike, start)
  const to = ts.getLineAndCharacterOfPosition(source as ts.SourceFileLike, start + length)
  return {
    code,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    severity: category === ts.DiagnosticCategory.Error ? "error" : category === ts.DiagnosticCategory.Warning ? "warning" : "info",
    startLineNumber: from.line + 1,
    startColumn: from.character + 1,
    endLineNumber: to.line + 1,
    endColumn: to.character + 1
  }
}

export function prepareProject(request: ProjectDiagnosticsRequest) {
  const root = resolve(request.root)
  if (!statSync(root).isDirectory()) throw new Error("检查范围必须是项目文件夹")
  const realRoot = ts.sys.realpath?.(root) ?? root
  const withinProject = (path: string) => contains(root, path) && contains(realRoot, ts.sys.realpath?.(path) ?? path)
  const target = request.path && resolve(request.path)
  if (target && !withinProject(target)) throw new Error("检查文件必须位于当前项目内")
  const documents = new Map(request.documents.filter(({ path }) => withinProject(path)).map(({ path, content }) => [canonical(path), content]))
  // 配置缓存与编辑缓冲区分开：连续请求可以复用 contexts，但每次必须使用本次 documents。
  // key 包含 target，因为同目录的不同文件可能被不同 tsconfig 的 include/exclude 覆盖。
  const { contexts, configurationErrors } = cachedProjectConfiguration(`${root}\0${target ?? ""}`, system => prepareConfiguration(root, target, withinProject, system))
  return { target, documents, withinProject, contexts, configurationErrors }
}

function prepareConfiguration(root: string, target: string | undefined, withinProject: (path: string) => boolean, system: typeof ts.sys) {
  const configurationErrors = new Set<string>()

  const configs = target ? nearestConfigs(root, dirname(target)) : ts.sys.readDirectory(root, [".json"], ignored, configNames.map(name => `**/${name}`)).sort()
  const parsedConfigs = new Map<string, ts.ParsedCommandLine>()
  const readConfig = (path: string) => {
    const config = ts.readJsonConfigFile(path, system.readFile)
    const parsed = ts.parseJsonSourceFileConfigFileContent(config, system, dirname(path), undefined, path, undefined, extraExtensions)
    for (const diagnostic of parsed.errors) {
      if (diagnostic.code !== 18003) configurationErrors.add(`${relative(root, path)} · ${configMessage(diagnostic)}`)
    }
    return parsed
  }
  // Walk references as well as conventional config names. A solution config
  // can contain zero source files of its own.
  for (const path of configs) {
    const key = canonical(path)
    if (parsedConfigs.has(key) || !withinProject(path)) continue
    const parsed = readConfig(path)
    parsedConfigs.set(key, parsed)
    for (const reference of parsed.projectReferences ?? []) {
      const configPath = ts.resolveProjectReferencePath(reference)
      if (!parsedConfigs.has(canonical(configPath))) configs.push(configPath)
    }
    if (target && parsed.fileNames.some(path => canonical(path) === canonical(target))) break
  }
  const projects = [...parsedConfigs.values()]
  const selected = target ? projects.filter(project => project.fileNames.some(path => canonical(path) === canonical(target))) : projects
  const contexts = selected.map(project => compilerContext(root, project.fileNames, project.options, project.projectReferences, system))
  if ((target || !projects.length) && !selected.length) {
    const inferredFiles = projects.length ? [] : ts.sys.readDirectory(root, sourceExtensions, ignored)
    const rootNames = target ? [...new Set([...inferredFiles, target])] : inferredFiles
    contexts.push(compilerContext(root, rootNames, {
      target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve, strict: true, skipLibCheck: true
    }, undefined, system))
  }
  return { contexts, configurationErrors: [...configurationErrors] }
}

function compilerContext(root: string, rootNames: string[], compilerOptions: ts.CompilerOptions, references?: readonly ts.ProjectReference[], system = ts.sys) {
  const options: ts.CompilerOptions = { ...compilerOptions, noEmit: true, allowNonTsExtensions: true }
  const directory = options.configFilePath ? dirname(String(options.configFilePath)) : root
  const vueOptions = options.configFilePath
    ? createParsedCommandLine(ts, { ...system, readFile: path => readVueConfig(path, system.readFile) }, String(options.configFilePath).replace(/\\/g, "/")).vueOptions
    : getDefaultCompilerOptions()
  return { directory, rootNames, options, vueOptions, references }
}

/** Uses the same Vue virtual-code mapping as vue-tsc without emitting or running project scripts. */
export function diagnoseProject(request: ProjectDiagnosticsRequest): ProjectDiagnosticsResult {
  const { target, documents, withinProject, contexts, configurationErrors } = prepareProject(request)
  if (!target) releaseProjectLanguageService()
  const found = new Map<string, ProjectDiagnosticsResult["files"][number]>()
  const seenDiagnostics = new Set<string>()
  for (const { directory, rootNames, options, vueOptions, references } of contexts) {
    if (!rootNames.length) continue
    let diagnostics: readonly ts.Diagnostic[]
    if (target) {
      const path = target.replace(/\\/g, "/")
      const { service } = projectLanguageService(directory, rootNames, options, vueOptions, references, documents)
      if (!service.getProgram()?.getSourceFile(path)) continue
      diagnostics = [...service.getSyntacticDiagnostics(path), ...service.getSemanticDiagnostics(path)]
    } else diagnostics = scanProjectFiles(directory, rootNames, options, vueOptions, references, documents, withinProject)
    const original = target && /\.vue$/i.test(target) ? documents.get(canonical(target)) ?? ts.sys.readFile(target) : undefined
    for (const diagnostic of diagnostics) {
      const { file, start, length } = diagnostic
      if (!file || start === undefined || length === undefined || !sourceExtensions.includes(extname(file.fileName).toLowerCase())) continue
      const path = resolve(file.fileName)
      if ((target && canonical(path) !== canonical(target)) || !withinProject(path)) continue
      const entry = toCodeDiagnostic(diagnostic as ts.DiagnosticWithLocation, original)
      const key = canonical(path)
      const fingerprint = JSON.stringify([key, entry])
      if (seenDiagnostics.has(fingerprint)) continue
      seenDiagnostics.add(fingerprint)
      const existing = found.get(key) ?? { path, diagnostics: [] }
      existing.diagnostics.push(entry)
      found.set(key, existing)
    }
  }
  return { files: [...found.values()], configurationErrors }
}

function scanProjectFiles(directory: string, rootNames: string[], options: ts.CompilerOptions, vueOptions: ReturnType<typeof getDefaultCompilerOptions>, projectReferences: readonly ts.ProjectReference[] | undefined, documents: Map<string, string>, withinProject: (path: string) => boolean) {
  const host = ts.createCompilerHost(options)
  host.getCurrentDirectory = () => directory
  const readFile = host.readFile
  host.readFile = path => documents.get(canonical(path)) ?? readFile(path)
  const createProgram = proxyCreateProgram(ts, ts.createProgram, () => [createProjectVuePlugin(options, vueOptions)])
  const program = createProgram({ rootNames, options, host, projectReferences })
  // Dependencies still participate in type resolution, but need no diagnostic pass of their own.
  const files = program.getSourceFiles().filter(file => sourceExtensions.includes(extname(file.fileName).toLowerCase()) && withinProject(file.fileName) && !/(?:^|[\\/])(?:node_modules|\.git|dist|build|out|coverage|\.next|\.nuxt|\.output)(?:[\\/]|$)/.test(relative(directory, file.fileName)))
  return files.flatMap(file => [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)])
}

function nearestConfigs(root: string, directory: string): string[] {
  const configs: string[] = []
  for (let current = directory; contains(root, current); current = dirname(current)) {
    const local = ts.sys.readDirectory(current, [".json"], undefined, configNames, 1)
    const standard = join(current, "tsconfig.json")
    configs.push(...local.sort((a, b) => Number(b === standard) - Number(a === standard) || a.localeCompare(b)))
    if (current === root) break
  }
  return configs
}
