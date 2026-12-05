import type { CodeDefinition, CodeTextSpan, ProjectFileEdit, ProjectLanguageOperation } from "@vessel/type"
import { projectDocuments } from "@/features/project-diagnostics/store"
import { toast } from "sonner"
import { applyProjectEdits } from "./apply-project-edits"
import { monaco } from "./monaco"
import { encodeProjectSemanticTokens, projectSemanticLegend } from "./project-semantic-tokens"

type Source = monaco.editor.ITextModel
type Location = monaco.languages.Location
export type RenameSymbol = { name: string; apply: (name: string) => Promise<void> }
let nextCommand = 0

export function queryProjectModel(root: string, model: Source, operation: ProjectLanguageOperation) {
  const path = model.uri.fsPath
  return window.electronAPI.getProjectLanguage({ ...operation, root, path, documents: projectDocuments(root, path, model.getValue()) })
}

export function projectModelSelector(source: Source): monaco.languages.LanguageFilter {
  const path = source.uri.fsPath
  return { language: source.getLanguageId(), scheme: source.uri.scheme, pattern: path, exclusive: !/[[\]{}*?]/.test(path) }
}

const asRange = (model: Source, span: CodeTextSpan) => monaco.Range.fromPositions(model.getPositionAt(span.start), model.getPositionAt(span.start + span.length))
const markdown = (value: string): monaco.IMarkdownString => ({ value })

export function registerProjectLanguage(editor: monaco.editor.IStandaloneCodeEditor, source: Source, root: string,
  loadLocations: (locations: CodeDefinition[]) => Promise<Location[]>, showRename: (rename: RenameSymbol) => void) {
  const selector = projectModelSelector(source)
  let disposed = false
  const isCurrent = (version: number) => !disposed && !source.isDisposed() && source.getVersionId() === version
  const semantic = monaco.languages.registerDocumentRangeSemanticTokensProvider(selector, {
    getLegend: () => projectSemanticLegend,
    async provideDocumentRangeSemanticTokens(model, range, token) {
      if (disposed || model !== source || token.isCancellationRequested) return null
      const version = model.getVersionId()
      const start = model.getOffsetAt(range.getStartPosition())
      const end = model.getOffsetAt(range.getEndPosition())
      // Range providers follow the viewport. Hidden retained editors do not run
      // an extra whole-file/project semantic pass on every keystroke.
      const result = await queryProjectModel(root, model, { kind: "semanticTokens", start, length: end - start }).catch(() => undefined)
      if (!result?.semanticTokens || token.isCancellationRequested || !isCurrent(version)) return null
      return { data: encodeProjectSemanticTokens(model, result.semanticTokens) }
    }
  })
  const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)
  const commandId = `vessel.project.applyCodeFix.${++nextCommand}`
  const quickFix = monaco.editor.registerCommand(commandId, (_accessor, edits: ProjectFileEdit[]) => {
    if (disposed) return
    void applyProjectEdits(root, edits).then(() => toast.success("已应用快速修复"), error => toast.error("快速修复失败", { description: errorMessage(error) }))
  })
  const hover = monaco.languages.registerHoverProvider(selector, {
    async provideHover(model, position, token) {
      if (disposed || model !== source) return null
      const version = model.getVersionId()
      const result = await queryProjectModel(root, model, { kind: "hover", offset: model.getOffsetAt(position) }).catch(() => undefined)
      if (!result?.hover || token.isCancellationRequested || !isCurrent(version)) return null
      const { span, text, documentation } = result.hover
      const fence = "`".repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), match => match[0].length + 1)))
      return { range: asRange(model, span), contents: [markdown(`${fence}typescript\n${text}\n${fence}`), ...(documentation ? [markdown(documentation)] : [])] }
    }
  })
  const hints = monaco.languages.registerInlayHintsProvider(selector, {
    displayName: "项目类型与参数提示",
    async provideInlayHints(model, range, token) {
      if (disposed || model !== source) return null
      const version = model.getVersionId()
      const start = model.getOffsetAt(range.getStartPosition())
      const end = model.getOffsetAt(range.getEndPosition())
      const result = await queryProjectModel(root, model, { kind: "inlayHints", start, length: end - start }).catch(() => undefined)
      if (!result?.inlayHints || token.isCancellationRequested || !isCurrent(version)) return null
      return { hints: result.inlayHints.map(hint => ({
        position: model.getPositionAt(hint.position), label: hint.text,
        kind: hint.kind === "parameter" ? monaco.languages.InlayHintKind.Parameter : monaco.languages.InlayHintKind.Type,
        paddingLeft: hint.paddingLeft, paddingRight: hint.paddingRight
      })), dispose() { /* Hints contain no retained editor state. */ } }
    }
  })
  const signature = monaco.languages.registerSignatureHelpProvider(selector, {
    signatureHelpTriggerCharacters: ["(", ",", "<"],
    async provideSignatureHelp(model, position, token) {
      if (disposed || model !== source) return null
      const version = model.getVersionId()
      const result = await queryProjectModel(root, model, { kind: "signature", offset: model.getOffsetAt(position) }).catch(() => undefined)
      if (!result?.signature || token.isCancellationRequested || !isCurrent(version)) return null
      const { activeSignature, activeParameter, items } = result.signature
      return { value: { activeSignature, activeParameter, signatures: items }, dispose: () => undefined }
    }
  })
  const references = monaco.languages.registerReferenceProvider(selector, {
    async provideReferences(model, position, context, token) {
      if (disposed || model !== source) return []
      const version = model.getVersionId()
      const result = await queryProjectModel(root, model, { kind: "references", offset: model.getOffsetAt(position), includeDeclaration: context.includeDeclaration }).catch(error => {
        if (isCurrent(version) && !token.isCancellationRequested) toast.error("查找引用失败", { description: errorMessage(error) })
      })
      if (!result?.locations || token.isCancellationRequested || !isCurrent(version)) return []
      const locations = await loadLocations(result.locations)
      return token.isCancellationRequested || !isCurrent(version) ? [] : locations
    }
  })
  const fixes = monaco.languages.registerCodeActionProvider(selector, {
    async provideCodeActions(model, _range, context, token) {
      if (disposed || model !== source) return null
      const markers = context.markers.filter(marker => marker.source === "TypeScript" && typeof marker.code === "string" && /^\d+$/.test(marker.code)).slice(0, 32)
      if (!markers.length) return null
      const version = model.getVersionId()
      const { tabSize, insertSpaces } = model.getOptions()
      const diagnostics = markers.map(marker => {
        const start = model.getOffsetAt({ lineNumber: marker.startLineNumber, column: marker.startColumn })
        const end = model.getOffsetAt({ lineNumber: marker.endLineNumber, column: marker.endColumn })
        return { code: Number(marker.code), start, length: end - start }
      })
      const result = await queryProjectModel(root, model, { kind: "fixes", diagnostics, tabSize, insertSpaces }).catch(() => undefined)
      if (!result?.fixes?.length || token.isCancellationRequested || !isCurrent(version)) return null
      return { actions: result.fixes.map(fix => ({ title: fix.title, kind: "quickfix", diagnostics: markers, command: { id: commandId, title: fix.title, arguments: [fix.edits] } })), dispose: () => undefined }
    }
  }, { providedCodeActionKinds: ["quickfix"] })
  const rename = editor.addAction({
    id: "vessel.project.renameSymbol", label: "在项目中重命名符号", keybindings: [monaco.KeyCode.F2],
    precondition: "!editorReadonly", keybindingContext: "editorTextFocus", contextMenuGroupId: "navigation", contextMenuOrder: 3,
    async run(instance) {
      const position = instance.getPosition()
      if (!position || instance.getModel() !== source) return
      const version = source.getVersionId()
      const offset = source.getOffsetAt(position)
      try {
        const result = await queryProjectModel(root, source, { kind: "prepareRename", offset })
        if (!isCurrent(version)) return
        if (!result.rename?.name) { toast.info(result.reason || "当前位置没有可重命名的符号"); return }
        showRename({ name: result.rename.name, async apply(name) {
          if (!isCurrent(version)) throw new Error("编辑器内容已变化，请重新发起重命名")
          const plan = await queryProjectModel(root, source, { kind: "rename", offset, name })
          if (!isCurrent(version)) throw new Error("编辑器内容已变化，请重新发起重命名")
          if (!plan.edits?.length) throw new Error(plan.reason || "没有可应用的重命名修改")
          await applyProjectEdits(root, plan.edits)
          toast.success(`已更新 ${plan.edits.length} 个文件`)
        } })
      } catch (error) {
        if (isCurrent(version)) toast.error("无法获取重命名位置", { description: errorMessage(error) })
      }
    }
  })
  return { dispose() { disposed = true; [semantic, quickFix, hover, hints, signature, references, fixes, rename].forEach(item => item.dispose()) } }
}
