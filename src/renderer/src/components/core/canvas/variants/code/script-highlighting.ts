import type { Monaco } from "@monaco-editor/react"
import type { languages } from "monaco-editor"
import { language as typescript } from "monaco-editor/esm/vs/basic-languages/typescript/typescript.js"
import { language as javascript } from "monaco-editor/esm/vs/basic-languages/javascript/javascript.js"

/** Keep upstream script/string/regex states; distinguish documentation and primitive types. */
export function registerScriptHighlighting(monaco: Monaco) {
  const grammars: [string, languages.IMonarchLanguage][] = [["typescript", typescript], ["javascript", javascript]]
  const registrations = grammars.map(([id, source]) => {
    return monaco.languages.setMonarchTokensProvider(id, {
      ...source,
      tokenizer: {
        ...source.tokenizer,
        common: [
          // VS Code gives TS primitive type keywords their own support.type scope.
          ...(id === "typescript" ? [[/\b(?:string|number|bigint|boolean|symbol|any|void|never|unknown)\b/, "type.primitive"] as languages.IMonarchLanguageRule] : []),
          ...source.tokenizer.common
        ],
        jsdoc: [
          [/@[A-Za-z][\w-]*/, "comment.doc.tag"],
          [/[^/*@]+/, "comment.doc"],
          [/\*\//, "comment.doc", "@pop"],
          [/[/*@]/, "comment.doc"]
        ]
      }
    })
  })
  return { dispose: () => registrations.forEach(registration => registration.dispose()) }
}
