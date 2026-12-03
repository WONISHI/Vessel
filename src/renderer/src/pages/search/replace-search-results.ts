import type { ContentMatch, ProjectFileEdit } from "@vessel/type"
import { documentSession, waitForDocumentWrites } from "@/components/core/canvas/session/document-session"

/** Use the returned occurrences, rather than replacing additional matches outside the displayed result. */
export function searchReplacementChanges(before: string, matches: ContentMatch[], replacement: string, query: string, regex: boolean, caseSensitive: boolean): ProjectFileEdit["changes"] {
  const lines = [0]
  for (const newline of before.matchAll(/\r\n|\r|\n/g)) lines.push(newline.index! + newline[0].length)
  const pattern = regex ? new RegExp(query, `my${caseSensitive ? "" : "i"}`) : undefined
  const changes = new Map<number, ProjectFileEdit["changes"][number]>()
  for (const match of matches) {
    const range = match.ranges[0]
    const start = lines[match.line - 1] + match.column - 1
    const expected = range ? match.text.slice(range.start, range.end) : ""
    if (!range || !Number.isFinite(start) || before.slice(start, start + expected.length) !== expected) throw new Error(`文件内容已变化，请重新搜索：${match.relativePath}`)
    let text = replacement
    if (pattern) {
      pattern.lastIndex = start
      const captures = pattern.exec(before)
      if (!captures || captures[0] !== expected) throw new Error(`匹配内容已变化，请重新搜索：${match.relativePath}`)
      text = replacement.replace(/\\(n|r|t|\\)/g, (_value, escape) => ({ n: "\n", r: "\r", t: "\t", "\\": "\\" })[escape]!)
        .replace(/\$(\$|&|`|'|<[^>]+>|\d{1,2})/g, (token, key: string) => {
          if (key === "$") return "$"
          if (key === "&") return captures[0]
          if (key === "`") return before.slice(0, start)
          if (key === "'") return before.slice(start + expected.length)
          if (key.startsWith("<")) return captures.groups ? captures.groups[key.slice(1, -1)] ?? "" : token
          const index = Number(key)
          if (index > 0 && index < captures.length) return captures[index] ?? ""
          if (key.length === 2 && Number(key[0]) > 0 && Number(key[0]) < captures.length) return (captures[Number(key[0])] ?? "") + key[1]
          return token
        })
    }
    changes.set(start, { start, length: expected.length, text })
  }
  return [...changes.values()]
}

const hash = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map(byte => byte.toString(16).padStart(2, "0")).join("")

export async function replaceSearchResults(root: string, groups: [string, ContentMatch[]][], replacement: string, query: string, regex: boolean, caseSensitive: boolean) {
  const [{ monaco }, { applyProjectEdits }] = await Promise.all([
    import("@/components/core/canvas/variants/code/monaco"),
    import("@/components/core/canvas/variants/code/apply-project-edits")
  ])
  const edits: ProjectFileEdit[] = []
  for (const [path, matches] of groups) {
    await waitForDocumentWrites(path)
    const disk = await window.electronAPI.readContent(path)
    const model = monaco.editor.getModel(monaco.Uri.file(path))
    const before = (model?.getValue() ?? documentSession(path).draft ?? disk).replace(/^\uFEFF/, "")
    edits.push({ path, before, beforeHash: await hash(before), diskHash: await hash(disk), utf8Bom: disk.startsWith("\uFEFF"), changes: searchReplacementChanges(before, matches, replacement, query, regex, caseSensitive) })
  }
  await applyProjectEdits(root, edits, window.electronAPI.replaceSearchContent)
  window.dispatchEvent(new CustomEvent("vessel:files-changed", { detail: edits.map(edit => ({ path: edit.path, type: "change" })) }))
}
