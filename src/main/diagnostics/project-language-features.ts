import type { CodeDefinition, ProjectFileEdit, ProjectLanguageRequest, ProjectLanguageResult } from "@vessel/type"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import ts from "typescript"
import { prepareProject } from "./project-code-diagnostics"
import { canonicalSourcePath, projectLanguageService } from "./project-language-service"
import { hashSource } from "../files/project-text-edits"

const moduleFile = /\.(?:vue|[cm]?[jt]sx?)$/i
const dependencyFile = /(?:^|[\\/])(?:node_modules|\.git)(?:[\\/]|$)/
const display = (parts: readonly ts.SymbolDisplayPart[] | undefined) => parts?.map(part => part.text).join("") ?? ""

function identifierName(name: string) {
  if (!/^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u.test(name)) return false
  const token = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, name).scan()
  return token < ts.SyntaxKind.FirstReservedWord || token > ts.SyntaxKind.LastReservedWord
}

/** All requests use the same project graph and Vue source mappings as editor diagnostics. */
export function queryProjectLanguage(request: ProjectLanguageRequest): ProjectLanguageResult {
  const { target, contexts, documents, withinProject } = prepareProject(request)
  const context = contexts[0]
  if (!target || !context) return {}
  const path = target.replace(/\\/g, "/")
  const { directory, rootNames, options, vueOptions, references } = context
  const { service, readSource } = projectLanguageService(directory, rootNames, options, vueOptions, references, documents)
  if (!service.getProgram()?.getSourceFile(path)) return {}
  const source = readSource(path)
  if (source === undefined || ("offset" in request && request.offset > source.length)) return {}
  const allowedEdit = (file: string) => moduleFile.test(file) && !dependencyFile.test(file) && withinProject(file)

  const locations = (spans: readonly ts.DocumentSpan[]): CodeDefinition[] => {
    const lines = new Map<string, ts.SourceFileLike>()
    const unique = new Map<string, CodeDefinition>()
    for (const { fileName, textSpan } of spans) {
      if (!lines.has(fileName)) {
        const content = readSource(fileName) ?? ts.sys.readFile(fileName)
        if (content === undefined) continue
        lines.set(fileName, { text: content } as ts.SourceFileLike)
      }
      const original = lines.get(fileName)!
      if (textSpan.start < 0 || textSpan.start + textSpan.length > original.text.length) continue
      const from = ts.getLineAndCharacterOfPosition(original, textSpan.start)
      const to = ts.getLineAndCharacterOfPosition(original, textSpan.start + textSpan.length)
      const location = { path: resolve(fileName), lineNumber: from.line + 1, column: from.character + 1, endLineNumber: to.line + 1, endColumn: to.character + 1 }
      unique.set(JSON.stringify(location), location)
    }
    return [...unique.values()]
  }

  const planEdits = (changes: readonly ts.FileTextChanges[]): ProjectFileEdit[] | undefined => {
    const edits = new Map<string, ProjectFileEdit>()
    let bytes = 0
    for (const change of changes) {
      const path = resolve(change.fileName)
      if (change.isNewFile || !allowedEdit(path)) return undefined
      let edit = edits.get(path)
      if (!edit) {
        const before = readSource(change.fileName)
        const disk = readFileSync(path)
        const decoded = disk.toString("utf8")
        const utf8Bom = decoded.startsWith("\uFEFF")
        if (before === undefined || !Buffer.from(decoded).equals(disk) || decoded.includes("\0") || (before !== decoded.replace(/^\uFEFF/, "") && !documents.has(canonicalSourcePath(path)))) return undefined
        bytes += before.length * 2
        if (bytes > 16 * 1024 ** 2) return undefined
        edit = { path, before, beforeHash: hashSource(utf8Bom && !before.startsWith("\uFEFF") ? "\uFEFF" + before : before), diskHash: hashSource(disk), utf8Bom, changes: [] }
        edits.set(path, edit)
      }
      for (const textChange of change.textChanges) {
        const { start, length } = textChange.span
        if (start < 0 || start + length > edit.before.length) return undefined
        if (!edit.changes.some(entry => entry.start === start && entry.length === length && entry.text === textChange.newText)) {
          edit.changes.push({ start, length, text: textChange.newText })
        }
      }
    }
    return [...edits.values()].filter(edit => edit.changes.length > 0)
  }

  switch (request.kind) {
    case "semanticTokens": {
      if (request.start > source.length) return { semanticTokens: [] }
      // Volar's proxy maps virtual TS spans back to the original Vue SFC. Reuse
      // this project's graph, including unsaved drafts, instead of a second parser.
      return { semanticTokens: service.getEncodedSemanticClassifications(path, {
        start: request.start, length: Math.min(request.length, source.length - request.start)
      }, ts.SemanticClassificationFormat.TwentyTwenty).spans }
    }
    case "inlayHints": {
      if (request.start > source.length) return { inlayHints: [] }
      const hints = service.provideInlayHints(path, { start: request.start, length: Math.min(request.length, source.length - request.start) }, {
        includeInlayParameterNameHints: "all", includeInlayParameterNameHintsWhenArgumentMatchesName: false,
        includeInlayVariableTypeHints: true, includeInlayVariableTypeHintsWhenTypeMatchesName: false,
        includeInlayFunctionParameterTypeHints: true, includeInlayPropertyDeclarationTypeHints: true,
        includeInlayFunctionLikeReturnTypeHints: true, includeInlayEnumMemberValueHints: true
      })
      return { inlayHints: hints.filter(hint => hint.position >= request.start && hint.position <= request.start + request.length && hint.position <= source.length).slice(0, 1000).map(hint => ({
        position: hint.position, text: hint.text || hint.displayParts?.map(part => part.text).join("") || "",
        kind: hint.kind === ts.InlayHintKind.Parameter ? "parameter" as const : "type" as const,
        paddingLeft: hint.whitespaceBefore, paddingRight: hint.whitespaceAfter
      })).filter(hint => hint.text) }
    }
    case "definition": {
      const definition = service.getDefinitionAndBoundSpan(path, request.offset)
      return { locations: locations(definition?.definitions ?? []).map(location => ({ ...location, originSpan: definition?.textSpan })) }
    }
    case "hover": {
      const hover = service.getQuickInfoAtPosition(path, request.offset)
      return hover ? { hover: { span: hover.textSpan, text: display(hover.displayParts), documentation: display(hover.documentation) } } : {}
    }
    case "signature": {
      const signature = service.getSignatureHelpItems(path, request.offset, { triggerReason: { kind: "invoked" } })
      if (!signature?.items.length) return {}
      const selected = signature.items[signature.selectedItemIndex]
      return { signature: {
        activeSignature: signature.selectedItemIndex,
        activeParameter: Math.max(0, Math.min(signature.argumentIndex, (selected?.parameters.length ?? 1) - 1)),
        items: signature.items.map(item => ({
          label: display(item.prefixDisplayParts) + item.parameters.map(parameter => display(parameter.displayParts)).join(display(item.separatorDisplayParts)) + display(item.suffixDisplayParts),
          documentation: display(item.documentation),
          parameters: item.parameters.map(parameter => ({ label: display(parameter.displayParts), documentation: display(parameter.documentation) }))
        }))
      } }
    }
    case "references": {
      const referenced = service.findReferences(path, request.offset) ?? []
      return { locations: locations(referenced.flatMap(symbol => {
        const entries = symbol.references.filter(entry => request.includeDeclaration || !entry.isDefinition)
        return request.includeDeclaration ? [symbol.definition, ...entries] : entries
      })) }
    }
    case "prepareRename":
    case "rename": {
      const info = service.getRenameInfo(path, request.offset, { allowRenameOfImportPath: false })
      if (!info.canRename) return { reason: info.localizedErrorMessage }
      const rename = { span: info.triggerSpan, name: source.slice(info.triggerSpan.start, info.triggerSpan.start + info.triggerSpan.length) }
      if (request.kind === "prepareRename") return { rename }
      if (!identifierName(request.name)) return { reason: "请输入有效的 TypeScript 标识符" }
      const references = service.findRenameLocations(path, request.offset, false, false, { providePrefixAndSuffixTextForRename: true }) ?? []
      const changes = references.map(reference => {
        const { start, length } = reference.textSpan
        const original = readSource(reference.fileName)?.slice(start, start + length)
        const name = /\.vue$/i.test(reference.fileName) && original?.includes("-")
          ? request.name.replace(/([a-z\d])([A-Z])/g, "$1-$2").toLowerCase()
          : request.name
        return { fileName: reference.fileName, textChanges: [{ span: reference.textSpan, newText: `${reference.prefixText ?? ""}${name}${reference.suffixText ?? ""}` }] }
      })
      const edits = planEdits(changes)
      return edits?.length ? { edits } : { reason: "未找到可在当前项目内安全重命名的引用" }
    }
    case "fixes": {
      const settings: ts.FormatCodeSettings = { tabSize: request.tabSize, indentSize: request.tabSize, convertTabsToSpaces: request.insertSpaces, newLineCharacter: source.includes("\r\n") ? "\r\n" : "\n", insertSpaceAfterCommaDelimiter: true }
      const grouped = new Map<string, { start: number; length: number; codes: number[] }>()
      for (const { code, start, length } of request.diagnostics) {
        if (start + length > source.length) continue
        const key = `${start}:${length}`
        const entry = grouped.get(key) ?? { start, length, codes: [] }
        entry.codes.push(code)
        grouped.set(key, entry)
      }
      const fixes = new Map<string, NonNullable<ProjectLanguageResult["fixes"]>[number]>()
      for (const { start, length, codes } of grouped.values()) {
        for (const fix of service.getCodeFixesAtPosition(path, start, start + length, codes, settings, {})) {
          if (fix.commands?.length) continue
          const edits = planEdits(fix.changes)
          if (edits?.length) fixes.set(JSON.stringify([fix.description, edits.map(edit => [edit.path, edit.changes])]), { title: fix.description, edits })
        }
      }
      return { fixes: [...fixes.values()] }
    }
  }
}
