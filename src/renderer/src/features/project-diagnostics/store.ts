import type { CodeDiagnostic, ProjectDiagnosticsRequest, ProjectDiagnosticsResult } from "@vessel/type"
import { documentDrafts } from "@/components/core/canvas/session/document-session"

export const isProjectSource = (path: string) => /\.(?:vue|[cm]?tsx?)$/i.test(path)
const pathKey = (path: string) => {
  const key = path.replace(/\\/g, "/").replace(/\/$/, "")
  return /^(?:[a-z]:\/|\/\/)/i.test(key) ? key.toLowerCase() : key
}

export function projectDocuments(root: string, path?: string, content?: string): ProjectDiagnosticsRequest["documents"] {
  const prefix = `${pathKey(root)}/`
  const target = path && pathKey(path)
  const documents = documentDrafts().filter(draft => isProjectSource(draft.path) && pathKey(draft.path).startsWith(prefix) && pathKey(draft.path) !== target)
  if (path !== undefined && content !== undefined) documents.push({ path, content })
  return documents
}
type Files = ReadonlyMap<string, ProjectDiagnosticsResult["files"][number]>
type DiagnosticDecoration = { count: number; severity: "error" | "warning" }
type Snapshot = {
  files: Files
  decorations: ReadonlyMap<string, DiagnosticDecoration>
  errors: number
  scanning: boolean
  scanned: boolean
  configurationErrors: string[]
  scanError: string
}
export const emptyDiagnostics: Snapshot = {
  files: new Map(), decorations: new Map(), errors: 0, scanning: false, scanned: false, configurationErrors: [], scanError: ""
}

export class ProjectDiagnosticsStore {
  private snapshot = emptyDiagnostics
  private listeners = new Set<() => void>()
  private revision = 0
  private fileRevisions = new Map<string, number>()
  private completedScan = 0
  private activeScan: { revision: number; deleted: Set<string> } | undefined
  private rootKey: string

  constructor(private root: string) { this.rootKey = pathKey(root) }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getSnapshot = () => this.snapshot
  getDecoration = (path: string) => this.snapshot.decorations.get(pathKey(path))
  getFile = (path: string) => this.snapshot.files.get(pathKey(path))

  private publish(update: Partial<Snapshot>) {
    const next = { ...this.snapshot, ...update }
    if (update.files) {
      const decorations = new Map<string, DiagnosticDecoration>()
      next.errors = 0
      for (const [path, { diagnostics }] of update.files) {
        const errors = diagnostics.filter(diagnostic => diagnostic.severity === "error").length
        const warnings = diagnostics.filter(diagnostic => diagnostic.severity === "warning").length
        if (!errors && !warnings) continue
        next.errors += errors
        for (let ancestor = path; ancestor === this.rootKey || ancestor.startsWith(`${this.rootKey}/`); ancestor = ancestor.slice(0, ancestor.lastIndexOf("/"))) {
          const previous = decorations.get(ancestor)
          decorations.set(ancestor, {
            count: (previous?.count ?? 0) + errors + warnings,
            severity: errors || previous?.severity === "error" ? "error" : "warning"
          })
          if (ancestor === this.rootKey) break
        }
      }
      for (const [path, decoration] of decorations) {
        const previous = this.snapshot.decorations.get(path)
        if (previous?.count === decoration.count && previous.severity === decoration.severity) decorations.set(path, previous)
      }
      next.decorations = decorations
    }
    this.snapshot = next
    this.listeners.forEach(listener => listener())
  }

  private request(path?: string, content?: string): ProjectDiagnosticsRequest {
    return { root: this.root, path, documents: projectDocuments(this.root, path, content) }
  }

  checkFile(path: string, content: string, onResult: (error: string) => void) {
    const key = pathKey(path)
    const revision = ++this.revision
    this.fileRevisions.set(key, revision)
    let cancelled = false
    const current = () => !cancelled && this.fileRevisions.get(key) === revision && this.completedScan <= revision
    const timer = setTimeout(() => {
      void window.electronAPI.getProjectDiagnostics(this.request(path, content)).then(result => {
        if (!current()) return
        const diagnostics: CodeDiagnostic[] = result.files.find(file => pathKey(file.path) === key)?.diagnostics ?? []
        const files = new Map(this.snapshot.files)
        if (diagnostics.length) files.set(key, { path, diagnostics })
        else files.delete(key)
        this.publish({ files })
        onResult(result.configurationErrors[0] ?? "")
      }).catch(error => { if (current()) onResult(String(error)) })
    }, 600)
    return () => { cancelled = true; clearTimeout(timer) }
  }

  async scan() {
    if (this.activeScan) return
    const scan = { revision: ++this.revision, deleted: new Set<string>() }
    this.activeScan = scan
    this.publish({ scanning: true, scanError: "" })
    try {
      const result = await window.electronAPI.getProjectDiagnostics(this.request())
      const files = new Map(result.files.map(file => [pathKey(file.path), file]))
      const deleted = [...scan.deleted]
      for (const path of files.keys()) {
        if (deleted.some(prefix => path === prefix || path.startsWith(`${prefix}/`))) files.delete(path)
      }
      for (const [path, revision] of this.fileRevisions) {
        if (revision <= scan.revision) continue
        const newer = this.snapshot.files.get(path)
        if (newer) files.set(path, newer)
        else files.delete(path)
      }
      this.completedScan = scan.revision
      this.publish({ files, scanned: true, scanning: false, configurationErrors: result.configurationErrors })
    } catch (error) {
      this.publish({ scanning: false, scanError: String(error) })
    } finally { this.activeScan = undefined }
  }

  removePaths(paths: string[]) {
    const deleted = paths.map(pathKey).filter(path => path.startsWith(`${this.rootKey}/`))
    if (!deleted.length) return
    const isDeleted = (path: string) => deleted.some(prefix => path === prefix || path.startsWith(`${prefix}/`))
    deleted.forEach(path => this.activeScan?.deleted.add(path))
    for (const path of this.fileRevisions.keys()) {
      if (isDeleted(path)) this.fileRevisions.delete(path)
    }
    const files = new Map(this.snapshot.files)
    for (const path of files.keys()) {
      if (isDeleted(path)) files.delete(path)
    }
    if (files.size !== this.snapshot.files.size) this.publish({ files })
  }
}
