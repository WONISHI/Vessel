import type { editor } from "monaco-editor"
import light from "./light-default.json"
import dark from "./dark-default.json"
import dimmed from "./dark-dimmed.json"

/** TextMate scopes and Monaco's Monarch tokens differ; preserve official colors at that boundary. */
export function githubMonacoTheme(isDark: boolean, variant: "default" | "dimmed" = "default"): editor.IStandaloneThemeData {
  const source = isDark ? variant === "dimmed" ? dimmed : dark : light
  const color = (scope: string) => {
    let foreground = source.colors["editor.foreground"]
    for (const rule of source.tokenColors) {
      const scopes = typeof rule.scope === "string" ? [rule.scope] : rule.scope
      if (scopes?.includes(scope) && rule.settings.foreground) foreground = rule.settings.foreground
    }
    return foreground.replace(/^#/, "")
  }
  const mappings: [string[], string][] = [
    [["comment", "comment.doc"], "comment"],
    [["keyword", "keyword.flow", "keyword.control", "operator"], "keyword"],
    [["string", "string.escape", "attribute.value"], "string"],
    [["number", "number.hex", "constant", "predefined"], "constant"],
    [["tag", "tag.html", "tag.xml"], "entity.name.tag"],
    [["attribute.name", "attribute.name.html", "attribute.name.xml"], "meta.property-name"],
    [["string.key.json"], "support.type.property-name.json"],
    [["string.value.json"], "string"],
    [["type", "type.identifier"], "entity.name"],
    [["function", "function.identifier"], "entity.name.function"],
    [["variable"], "variable"],
    [["variable.expression"], "meta.property-name"],
    [["regexp"], "string.regexp"],
    [["invalid"], "invalid.illegal"]
  ]
  return {
    base: isDark ? "vs-dark" : "vs", inherit: true,
    rules: [
      { token: "", foreground: color("variable.other") },
      ...["identifier", "delimiter", "delimiter.html", "delimiter.xml"].map(token => ({ token, foreground: color("variable.other") })),
      ...mappings.flatMap(([tokens, scope]) => tokens.map(token => ({ token, foreground: color(scope) })))
    ],
    colors: {
      ...Object.fromEntries(Object.entries(source.colors).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
      "editor.lineHighlightBorder": "#00000000"
    }
  }
}
