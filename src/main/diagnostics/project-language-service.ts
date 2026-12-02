import { createLanguageServiceHost, createProxyLanguageService, resolveFileLanguageId } from "@volar/typescript"
import { createLanguage, createVueLanguagePlugin, FileMap, type VueCompilerOptions } from "@vue/language-core"
import { resolve } from "node:path"
import ts from "typescript"

let currentSession: { key: string; service: ReturnType<typeof createSession> } | undefined
const scriptPath = (path: string) => path.replace(/\\/g, "/")
export const canonicalSourcePath = (path: string) => ts.sys.useCaseSensitiveFileNames ? resolve(path) : resolve(path).toLowerCase()

export function createProjectVuePlugin(options: ts.CompilerOptions, vue: VueCompilerOptions) {
  const plugin = createVueLanguagePlugin(ts, options, vue, scriptPath)
  const create = plugin.createVirtualCode
  plugin.createVirtualCode = (...args) => {
    const code = create?.(...args)
    // Live and scan programs can hold different snapshots of the same SFC.
    // Evict the global Vue registry entry; each Volar Language owns its code.
    if (code) plugin.disposeVirtualCode?.(args[0], code)
    return code
  }
  return plugin
}

export function releaseProjectLanguageService() {
  currentSession?.service.dispose()
  currentSession = undefined
}

/** Reuse the active project's graph while typing. */
export function projectLanguageService(directory: string, roots: string[], options: ts.CompilerOptions, vue: VueCompilerOptions, references: readonly ts.ProjectReference[] | undefined, documents: Map<string, string>) {
  const key = JSON.stringify([directory, roots, options, vue, references])
  if (currentSession?.key !== key) {
    releaseProjectLanguageService()
    currentSession = { key, service: createSession(directory, roots, options, vue, references) }
  }
  return currentSession.service.update(documents)
}

function createSession(directory: string, roots: string[], options: ts.CompilerOptions, vue: VueCompilerOptions, references?: readonly ts.ProjectReference[]) {
  const sources = new FileMap<{ stamp: number | string | undefined; revision: number }>(ts.sys.useCaseSensitiveFileNames)
  let documents = new Map<string, string>()
  let revision = 0
  const vuePlugin = createProjectVuePlugin(options, vue)
  // The protocol host uses the virtual snapshot directly, without tsserver's leading offset.
  const getServiceScript = vuePlugin.typescript!.getServiceScript
  vuePlugin.typescript!.getServiceScript = root => {
    const script = getServiceScript(root)
    return script && { ...script, preventLeadingOffset: true }
  }
  const language = createLanguage([vuePlugin, { getLanguageId: resolveFileLanguageId }], new FileMap(ts.sys.useCaseSensitiveFileNames), path => {
    const previous = sources.get(path)
    if (previous?.revision === revision) return
    const draft = documents.get(canonicalSourcePath(path))
    const stamp = draft ?? ts.sys.getModifiedTime?.(path)?.getTime()
    if (previous && previous.stamp === stamp) {
      previous.revision = revision
      return
    }
    const text = draft ?? ts.sys.readFile(path)
    const snapshot = text === undefined ? undefined : ts.ScriptSnapshot.fromString(text)
    sources.set(path, { stamp, revision })
    if (snapshot) language.scripts.set(path, snapshot)
    else language.scripts.delete(path)
  })
  const host = createLanguageServiceHost(ts, ts.sys, language, scriptPath, {
    getCurrentDirectory: () => scriptPath(directory),
    getCompilationSettings: () => options,
    getScriptFileNames: () => roots.map(scriptPath),
    getProjectReferences: () => references,
    getProjectVersion: () => String(revision)
  })
  const service = ts.createLanguageService(host.languageServiceHost)
  const { proxy, initialize } = createProxyLanguageService(service)
  initialize(language)
  return {
    update(drafts: Map<string, string>) {
      documents = drafts
      revision++
      return {
        service: proxy,
        readSource(path: string) {
          const snapshot = language.scripts.get(scriptPath(path))?.snapshot
          return snapshot?.getText(0, snapshot.getLength())
        }
      }
    },
    dispose() {
      service.dispose()
      for (const name of sources.keys()) language.scripts.delete(name)
    }
  }
}
