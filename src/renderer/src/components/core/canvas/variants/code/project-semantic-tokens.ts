import type { editor, languages } from "monaco-editor"

// TypeScript TwentyTwenty's type order is part of its language-service protocol.
// Its final `member` classification corresponds to LSP/Monaco's `method` type.
export const projectSemanticLegend: languages.SemanticTokensLegend = {
  tokenTypes: ["class", "enum", "interface", "namespace", "typeParameter", "type", "parameter", "variable", "enumMember", "property", "function", "method"],
  tokenModifiers: ["readonly", "defaultLibrary"]
}

/** Monaco expects sorted, delta-encoded positions, not TypeScript's absolute triples. */
export function encodeProjectSemanticTokens(model: Pick<editor.ITextModel, "getPositionAt" | "getValueLength">, spans: number[]): Uint32Array {
  const tokens: { start: number; length: number; type: number; modifiers: number }[] = []
  const size = model.getValueLength()
  for (let index = 0; index + 2 < spans.length; index += 3) {
    const [start, length, classification] = spans.slice(index, index + 3)
    const type = (classification >> 8) - 1
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(length) || length <= 0 || start + length > size || type < 0 || type >= projectSemanticLegend.tokenTypes.length) continue
    // Declaration/local/static/async do not alter this palette; retain only the
    // standard modifiers used by our theme rules, in a deterministic order.
    const modifiers = (classification & 8 ? 1 : 0) | (classification & 16 ? 2 : 0)
    tokens.push({ start, length, type, modifiers })
  }
  tokens.sort((a, b) => a.start - b.start || a.length - b.length)
  const data: number[] = []
  let previousLine = 0, previousColumn = 0, previousEnd = -1
  for (const token of tokens) {
    if (token.start < previousEnd) continue
    const start = model.getPositionAt(token.start), end = model.getPositionAt(token.start + token.length)
    if (start.lineNumber !== end.lineNumber) continue
    const line = start.lineNumber - 1, column = start.column - 1
    data.push(line - previousLine, line === previousLine ? column - previousColumn : column, token.length, token.type, token.modifiers)
    previousLine = line; previousColumn = column; previousEnd = token.start + token.length
  }
  return new Uint32Array(data)
}
