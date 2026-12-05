import expand, { extract, resolveConfig } from "emmet"
import { isMarkupContent } from "./emmet-context"

export type EmmetCompletion = { label: string; text: string; start: number; end: number }
const aliases = Object.keys(resolveConfig({ syntax: "html" }).snippets)
const escapeSnippet = (value: string) => value.replace(/[\\$}]/g, "\\$&")

/** Runs in the shared tag worker, including parsing and bounded abbreviation expansion. */
export async function emmetCompletions(source: string, offset: number, indent: string, newline: string): Promise<EmmetCompletion[]> {
  if (source.length > 2_000_000) return []
  const lineStart = source.lastIndexOf("\n", offset - 1) + 1
  const lineEnd = source.indexOf("\n", offset)
  const line = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd)
  if (line.length > 2000) return []
  const found = extract(line, offset - lineStart)
  if (!found || found.abbreviation.length > 200) return []
  let start = lineStart + found.start
  // Replace a manually typed < as well, rather than producing <<div>.
  if (source[start - 1] === "<") start--
  if (!isMarkupContent(source, start)) return []
  const candidates = [...new Set([found.abbreviation, ...aliases.filter(name => name.startsWith(found.abbreviation))])].slice(0, 40)
  const results: EmmetCompletion[] = []
  for (const label of candidates) {
    try {
      const text = expand(label, {
        syntax: "html", maxRepeat: 100,
        options: {
          "output.indent": indent, "output.newline": newline,
          "output.field": (index, placeholder) => `\${${index + 1}${placeholder ? `:${escapeSnippet(placeholder)}` : ""}}`,
          "output.text": escapeSnippet
        }
      })
      if (text && text.length <= 100_000) results.push({ label, text, start, end: lineStart + found.end })
    } catch { /* A partially typed abbreviation need not be valid yet. */ }
  }
  return results
}
