import type { editor } from "monaco-editor"
import light from "./light-default.json"
import dark from "./dark-default.json"
import dimmed from "./dark-dimmed.json"

/** TextMate scopes and Monaco's Monarch tokens differ; preserve official colors at that boundary. */
export function githubMonacoTheme(isDark: boolean, variant: "default" | "dimmed" = "default"): editor.IStandaloneThemeData {
  const source = isDark ? variant === "dimmed" ? dimmed : dark : light
  const color = (scope: string) => {
    let foreground = source.colors["editor.foreground"]
    let specificity = -1
    for (const rule of source.tokenColors) {
      const scopes = typeof rule.scope === "string" ? [rule.scope] : rule.scope
      for (const selector of scopes ?? []) {
        // TextMate inherits parent scopes. An exact-match-only lookup loses
        // semantic scopes such as entity.name.type and variable.other.constant.property.
        if ((scope === selector || scope.startsWith(selector + ".")) && selector.length >= specificity && rule.settings.foreground) {
          foreground = rule.settings.foreground
          specificity = selector.length
        }
      }
    }
    return foreground.replace(/^#/, "")
  }
  const mappings: [string[], string][] = [
    [["comment", "comment.doc"], "comment"],
    [["comment.doc.tag"], "keyword"],
    [["keyword", "keyword.flow", "keyword.control", "operator"], "keyword"],
    [["string", "string.escape", "attribute.value"], "string"],
    [["number", "number.hex", "constant", "predefined"], "constant"],
    [["tag", "tag.html", "tag.xml"], "entity.name.tag"],
    [["attribute.name", "attribute.name.html", "attribute.name.xml"], "meta.property-name"],
    [["string.key.json"], "support.type.property-name.json"],
    [["string.value.json"], "string"],
    [["type", "type.identifier"], "entity.name"],
    [["type.primitive"], "support.type.primitive"],
    [["function", "function.identifier"], "entity.name.function"],
    [["variable"], "variable"],
    [["variable.expression"], "meta.property-name"],
    [["regexp"], "string.regexp"],
    [["invalid"], "invalid.illegal"]
  ]
  const semanticScopes: Record<string, string> = {
    class: "entity.name.type.class", enum: "entity.name.type.enum", interface: "entity.name.type.interface",
    namespace: "entity.name.namespace", typeParameter: "entity.name.type.parameter", type: "entity.name.type",
    parameter: "variable.parameter", variable: "variable.other.readwrite", enumMember: "variable.other.enummember",
    property: "variable.other.property", function: "entity.name.function", method: "entity.name.function.member"
  }
  return {
    base: isDark ? "vs-dark" : "vs", inherit: true,
    rules: [
      { token: "", foreground: color("variable.other") },
      ...["identifier", "delimiter", "delimiter.html", "delimiter.xml"].map(token => ({ token, foreground: color("variable.other") })),
      ...mappings.flatMap(([tokens, scope]) => tokens.map(token => ({ token, foreground: color(scope) }))),
      // Standalone Monaco resolves semantic type/modifier names directly against
      // theme tokens; it does not apply VS Code's TextMate semantic scope fallback.
      ...Object.entries(semanticScopes).flatMap(([type, scope]) => ["", ".readonly", ".defaultLibrary", ".readonly.defaultLibrary"].map(modifiers => ({
        token: type + modifiers,
        foreground: color(modifiers.includes("readonly") && (type === "variable" || type === "property") ? "variable.other.constant" : scope)
      })))
    ],
    colors: {
      ...Object.fromEntries(Object.entries(source.colors).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
      "editor.lineHighlightBorder": "#00000000"
    }
  }
}
