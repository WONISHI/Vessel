// Commas inside glob braces/classes belong to the pattern, e.g. **/*.{ts,vue}.
export function splitSearchGlobs(value = ""): string[] {
  const parts: string[] = []
  let start = 0, braces = 0, brackets = 0, escaped = false
  for (let index = 0; index < value.length; index++) {
    const char = value[index]
    if (escaped) { escaped = false; continue }
    if (char === "\\") { escaped = true; continue }
    if (char === "[") brackets++
    if (char === "]") brackets = Math.max(0, brackets - 1)
    if (!brackets) {
      if (char === "{") braces++
      if (char === "}") braces = Math.max(0, braces - 1)
      if (char === "," && !braces) { parts.push(value.slice(start, index)); start = index + 1 }
    }
  }
  parts.push(value.slice(start))
  return parts.map(part => part.trim()).filter(Boolean)
}

/** VS Code's search view treats src as any src subtree, *.ts as any basename. */
export function searchGlobPatterns(value = ""): string[] {
  return splitSearchGlobs(value).flatMap(pattern => {
    const rooted = pattern.startsWith("./") || pattern.startsWith("/")
    pattern = pattern.replace(/^(?:\.\/|\/)/, "").replace(/\/$/, "")
    if (!rooted && !pattern.startsWith("**/")) pattern = `**/${pattern}`
    return [pattern, `${pattern}/**`]
  })
}
