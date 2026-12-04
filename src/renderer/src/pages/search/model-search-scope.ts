import { parse } from "monaco-editor/esm/vs/base/common/glob.js"
import { searchGlobPatterns } from "../../../../shared/content-search-patterns"
import type { ContentSearchOptions } from "@vessel/type"

const normalize = (path: string) => {
  const parts: string[] = []
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  }
  return (path.startsWith("/") ? "/" : "") + parts.join("/")
}

/** Open buffers respect query filters, not .gitignore (the same rule as VS Code).
 * Use Monaco's own VS Code glob matcher so brace/globstar filters agree with the editor.
 * No editor or language worker is imported by this utility.
 */
export function createModelSearchScope(options: Pick<ContentSearchOptions, "root" | "paths" | "include" | "exclude">, ignoredPatterns: string[] = []) {
  const root = normalize(options.root)
  const includes = searchGlobPatterns(options.include).map(parse)
  const excludes = [...searchGlobPatterns(options.exclude), ...ignoredPatterns.flatMap(pattern => searchGlobPatterns(pattern))].map(parse)
  const scopes = (options.paths ?? []).map(path => normalize(/^(\/|[a-z]:[\\/])/i.test(path) ? path : `${root}/${path}`))
  return (path: string): string | undefined => {
    path = normalize(path)
    if (!root || !path.startsWith(`${root === "/" ? "" : root}/`)) return
    if (scopes.length && !scopes.some(scope => path === scope || path.startsWith(`${scope}/`))) return
    const relativePath = path.slice(root === "/" ? 1 : root.length + 1)
    if (includes.length && !includes.some(match => match(relativePath))) return
    if (excludes.some(match => match(relativePath))) return
    return relativePath
  }
}
