/** Scan incomplete markup too: an unfinished quoted attribute may be absent from an AST. */
export function isMarkupContent(source: string, offset: number): boolean {
  let raw = ""
  for (let i = 0; i < offset;) {
    if (raw) {
      const closing = new RegExp(`</${raw}\\s*>`, "ig")
      closing.lastIndex = i
      const match = closing.exec(source)
      if (!match || match.index >= offset) return false
      i = match.index
      raw = ""
    }
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4)
      if (end < 0 || end + 3 > offset) return false
      i = end + 3
      continue
    }
    if (source.startsWith("{{", i)) {
      let quote = "", depth = 0
      i += 2
      for (; i < offset; i++) {
        const char = source[i]
        if (quote) {
          if (char === "\\") i++
          else if (char === quote) quote = ""
        } else if (char === '"' || char === "'" || char === "`") quote = char
        else if (char === "{") depth++
        else if (char === "}" && depth) depth--
        else if (source.startsWith("}}", i)) break
      }
      if (i + 2 > offset) return false
      i += 2
      continue
    }
    if (source[i] !== "<" || !/[\w!/?]/.test(source[i + 1] ?? "")) { i++; continue }
    const tag = /^<(\/?)([\w.:-]+)/.exec(source.slice(i, i + 128))
    let quote = "", end = i + 1
    for (; end < offset; end++) {
      const char = source[end]
      if (quote) { if (char === quote) quote = "" }
      else if (char === '"' || char === "'") quote = char
      else if (char === ">") break
    }
    if (end >= offset) return false
    const name = tag?.[2].toLowerCase()
    if (tag?.[1] === "" && (name === "script" || name === "style") && source[end - 1] !== "/") raw = name
    i = end + 1
  }
  return !raw
}
