export interface CodeDiagnostic {
  message: string
  code: number
  severity: "error" | "warning" | "info"
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
}

export interface ProjectDiagnosticsRequest {
  root: string
  /** Omit to check every configured project in the workspace. */
  path?: string
  documents: { path: string; content: string }[]
}

export interface ProjectDiagnosticsResult {
  files: { path: string; diagnostics: CodeDiagnostic[] }[]
  configurationErrors: string[]
}

export interface CodeTextSpan { start: number; length: number }

type CursorOperation = "definition" | "hover" | "signature" | "prepareRename"
export type ProjectLanguageOperation =
  | { [Kind in CursorOperation]: { kind: Kind; offset: number } }[CursorOperation]
  | { kind: "references"; offset: number; includeDeclaration: boolean }
  | { kind: "rename"; offset: number; name: string }
  | { kind: "fixes"; diagnostics: (CodeTextSpan & { code: number })[]; tabSize: number; insertSpaces: boolean }
  | { kind: "inlayHints"; start: number; length: number }
  | { kind: "semanticTokens"; start: number; length: number }

export type ProjectLanguageRequest = ProjectDiagnosticsRequest & { path: string } & ProjectLanguageOperation

export interface ProjectFileEdit {
  path: string
  before: string
  beforeHash: string
  diskHash: string
  utf8Bom?: boolean
  changes: (CodeTextSpan & { text: string })[]
}

export interface ProjectLanguageResult {
  /** TypeScript TwentyTwenty triples: source offset, UTF-16 length, encoded classification. */
  semanticTokens?: number[]
  inlayHints?: { position: number; text: string; kind: "type" | "parameter"; paddingLeft?: boolean; paddingRight?: boolean }[]
  locations?: CodeDefinition[]
  hover?: { span: CodeTextSpan; text: string; documentation: string }
  signature?: {
    activeSignature: number
    activeParameter: number
    items: { label: string; documentation: string; parameters: { label: string; documentation: string }[] }[]
  }
  rename?: { span: CodeTextSpan; name: string }
  edits?: ProjectFileEdit[]
  fixes?: { title: string; edits: ProjectFileEdit[] }[]
  reason?: string
}

export interface ProjectEditWrite {
  path: string
  content: string
  beforeHash: string
  diskHash: string
}

export interface CodeDefinitionRequest {
  path: string
  content: string
  offset: number
}

export interface CodeDefinition {
  originSpan?: CodeTextSpan
  path: string
  lineNumber: number
  column: number
  endLineNumber: number
  endColumn: number
}
