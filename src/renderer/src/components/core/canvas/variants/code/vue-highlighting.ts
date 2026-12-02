import type { Monaco } from "@monaco-editor/react"

/** Vue templates need expression tokens, rather than HTML's single attribute-value string. */
export function registerVueHighlighting(monaco: Monaco) {
  monaco.languages.register({ id: "vue", extensions: [".vue"], aliases: ["Vue"] })
  monaco.languages.setLanguageConfiguration("vue", {
    comments: { blockComment: ["<!--", "-->"] },
    brackets: [["{", "}"], ["[", "]"], ["(", ")"]],
    autoClosingPairs: [{ open: "{", close: "}" }, { open: "[", close: "]" }, { open: "(", close: ")" }, { open: '"', close: '"' }, { open: "'", close: "'" }]
  })
  return monaco.languages.setMonarchTokensProvider("vue", {
    tokenPostfix: ".vue", defaultToken: "",
    tokenizer: {
      root: [
        [/<!--/, "comment", "@comment"],
        [/(<)(script\b)/, ["delimiter", { token: "tag", next: "@scriptTag" }]],
        [/(<)(style\b)/, ["delimiter", { token: "tag", next: "@styleTag" }]],
        [/{{/, { token: "delimiter", next: "@interpolation" }],
        [/(<\/?)([\w.-]+)/, ["delimiter", { token: "tag", next: "@tag" }]],
        [/[^<{]+/, ""], [/./, ""]
      ],
      comment: [[/-->/, "comment", "@pop"], [/[^-]+/, "comment"], [/./, "comment"]],
      tag: [
        [/\/?>/, "delimiter", "@pop"],
        [/(v-[\w:.[\]-]+|[:@#][\w:.[\]-]+)(\s*)(=)(\s*)/, ["attribute.name", "", "delimiter", { token: "", next: "@binding" }]],
        { include: "@attributes" }
      ],
      attributes: [
        [/"/, "attribute.value", "@doubleString"], [/'/, "attribute.value", "@singleString"],
        [/[\w:@#.[\]-]+/, "attribute.name"], [/=/, "delimiter"], [/\s+/, ""], [/./, "delimiter"]
      ],
      doubleString: [[/"/, "attribute.value", "@pop"], [/[^"\n]+/, "attribute.value"]],
      singleString: [[/'/, "attribute.value", "@pop"], [/[^'\n]+/, "attribute.value"]],
      binding: [[/"/, "delimiter", "@doubleBinding"], [/'/, "delimiter", "@singleBinding"], [/\s+/, ""], [/./, { token: "@rematch", next: "@pop" }]],
      doubleBinding: [[/"/, "delimiter", "@pop"], { include: "@expression" }],
      singleBinding: [[/'/, "delimiter", "@pop"], { include: "@expression" }],
      interpolation: [[/}}/, "delimiter", "@pop"], { include: "@expression" }],
      expression: [
        [/'(?:[^'\\]|\\.)*'/, "string"], [/"(?:[^"\\]|\\.)*"/, "string"], [/`(?:[^`\\]|\\.)*`/, "string"],
        [/\b(?:true|false|null|undefined)\b/, "keyword"], [/\b\d+(?:\.\d+)?\b/, "number"],
        [/[\w$]+(?=\s*\()/, "function.identifier"], [/[\w$]+/, "variable.expression"], [/\s+/, ""], [/./, "delimiter"]
      ],
      scriptTag: [[/>/, { token: "delimiter", switchTo: "@scriptBody", nextEmbedded: "typescript" }], { include: "@attributes" }],
      scriptBody: [[/<\/script\s*>/, { token: "@rematch", next: "@pop", nextEmbedded: "@pop" }]],
      styleTag: [[/>/, { token: "delimiter", switchTo: "@styleBody", nextEmbedded: "css" }], { include: "@attributes" }],
      styleBody: [[/<\/style\s*>/, { token: "@rematch", next: "@pop", nextEmbedded: "@pop" }]]
    }
  })
}
