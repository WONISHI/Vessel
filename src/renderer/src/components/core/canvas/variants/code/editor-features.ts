import type { editor } from "monaco-editor"

export const codeEditorFeatures: editor.IStandaloneEditorConstructionOptions = {
  // 按用户要求关闭括号范围线与灰底内联标签；VS Code 默认也不展示括号引导线和 JS/TS 参数名标签。
  // 保留普通缩进线和括号着色，关闭 inlay controller 后也不会继续触发提示查询。
  guides: { bracketPairs: false, bracketPairsHorizontal: false, highlightActiveBracketPair: true },
  bracketPairColorization: { enabled: true },
  inlayHints: { enabled: "off" },
  linkedEditing: true,
  snippetSuggestions: "top",
  quickSuggestions: { other: true, comments: false, strings: false },
  suggestOnTriggerCharacters: true,
  smoothScrolling: true,
  cursorSmoothCaretAnimation: "on"
}
