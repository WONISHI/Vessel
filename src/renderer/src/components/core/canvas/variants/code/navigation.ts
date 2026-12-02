import type { WorkspaceContextType } from '@/components/workspace/types/workspace'
import type { CodeDefinition } from '@vessel/type'
import { disposeUnusedCodeModel } from '@/components/core/canvas/session/code-model'
import { readDocument } from '@/components/core/canvas/session/document-session'
import { codeLanguage } from './language'
import { monaco } from './monaco'
import { openCodeLocation } from './search-bridge'
import { projectModelSelector, queryProjectModel, registerProjectLanguage, type RenameSymbol } from './project-language-providers'
import { isProjectSource } from '@/features/project-diagnostics/store'
import { toast } from 'sonner'

/** Monaco supplies F12, Cmd/Ctrl-click, underlining, peek and the definition context menu. */
export function registerCodeNavigation(editor: monaco.editor.IStandaloneCodeEditor, workspace: WorkspaceContextType, project?: { root: string; showRename: (rename: RenameSymbol) => void }) {
  const source = editor.getModel()
  if (!source || !/\.(vue|[cm]?[jt]sx?)$/i.test(source.uri.fsPath)) return { dispose() { /* This file has no project definition provider. */ } }
  let disposed = false
  let cached: { key: string; at: number; value: Promise<monaco.languages.LocationLink[]> } | undefined
  const previews = new Set<monaco.editor.ITextModel>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const activeProject = project && isProjectSource(source.uri.fsPath) ? project : undefined
  const loadLocations = async (results: CodeDefinition[]) => {
    const locations: monaco.languages.LocationLink[] = []
    const unavailable = new Set<string>()
    for (const result of results) {
      if (disposed) break
      if (unavailable.has(result.path)) continue
      const uri = monaco.Uri.file(result.path)
      if (!monaco.editor.getModel(uri)) {
        const text = await readDocument(result.path).catch(() => undefined)
        if (disposed) break
        if (text === undefined) { unavailable.add(result.path); continue }
        if (!monaco.editor.getModel(uri)) {
          const preview = monaco.editor.createModel(text, codeLanguage(result.path) || 'plaintext', uri)
          previews.add(preview)
          const timer = setTimeout(() => { timers.delete(timer); disposeUnusedCodeModel(preview); previews.delete(preview) }, 60_000)
          timers.add(timer)
        }
      }
      const selection = new monaco.Range(result.lineNumber, result.column, result.endLineNumber, result.endColumn)
      const target = monaco.editor.getModel(uri)
      // Module definitions can be a zero-length position at the start of the file.
      // Give Monaco source context for its definition preview while preserving the jump position.
      const range = target && selection.startLineNumber === selection.endLineNumber && selection.startColumn === selection.endColumn
        ? new monaco.Range(selection.startLineNumber, selection.startColumn, target.getLineCount(), target.getLineMaxColumn(target.getLineCount()))
        : selection
      const originSelectionRange = result.originSpan ? monaco.Range.fromPositions(source.getPositionAt(result.originSpan.start), source.getPositionAt(result.originSpan.start + result.originSpan.length)) : undefined
      locations.push({ uri, range, targetSelectionRange: selection, originSelectionRange })
    }
    return locations
  }
  const language = activeProject && registerProjectLanguage(editor, source, activeProject.root, loadLocations, activeProject.showRename)
  const definitions = monaco.languages.registerDefinitionProvider(activeProject ? projectModelSelector(source) : source.getLanguageId(), {
    async provideDefinition(model, position, token) {
      if (disposed || model !== source) return []
      const version = model.getVersionId()
      const offset = model.getOffsetAt(position)
      const key = `${version}:${offset}`
      if (cached?.key !== key || Date.now() - cached.at > 500) {
        const request = activeProject
          ? queryProjectModel(activeProject.root, model, { kind: 'definition', offset }).then(result => result.locations ?? [])
          : window.electronAPI.getCodeDefinitions({ path: model.uri.fsPath, content: model.getValue(), offset })
        const value = request.then(loadLocations).catch(error => { if (!disposed && !token.isCancellationRequested) toast.error('查询代码定义失败', { description: String(error) }); return [] })
        cached = { key, at: Date.now(), value }
      }
      const locations = await cached.value
      return disposed || token.isCancellationRequested || model.getVersionId() !== version ? [] : locations
    }
  })
  const opener = monaco.editor.registerEditorOpener({
    openCodeEditor(origin, resource, selection) {
      if (origin !== editor || resource.scheme !== 'file') return false
      const path = resource.fsPath
      const position = selection && 'startLineNumber' in selection ? { lineNumber: selection.startLineNumber, column: selection.startColumn } : selection || { lineNumber: 1, column: 1 }
      openCodeLocation(workspace.openWorkspaceFile, path, position)
      return true
    }
  })
  return { dispose() {
    disposed = true
    language?.dispose()
    definitions.dispose()
    opener.dispose()
    for (const timer of timers) clearTimeout(timer)
    // The destination can mount on the next React commit; defer cleanup until it retains the model.
    setTimeout(() => { for (const preview of previews) disposeUnusedCodeModel(preview) }, 1000)
  } }
}
