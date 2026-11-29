import "@/components/core/canvas/variants/code/monaco"
import { registerMonacoTheme } from "@/components/core/canvas/variants/code/theme"
import { useMonacoTheme } from "@/features/editor-appearance/use-monaco-theme"
import Editor, { type Monaco, type OnMount } from "@monaco-editor/react"
import type { editor } from "monaco-editor"

export type SqlEditorInstance = editor.IStandaloneCodeEditor

/** Monaco editor configured for SQL; Ctrl/Cmd+Enter triggers `onRun`. */
export function SqlEditor({ value, onChange, onRun, onMount }: { value: string; onChange: (value: string) => void; onRun: () => void; onMount: (instance: SqlEditorInstance) => void }) {
  const theme = useMonacoTheme()
  const handleMount: OnMount = (instance, monaco) => {
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, onRun)
    onMount(instance)
  }
  return (
    <Editor
      height="100%"
      theme={theme}
      beforeMount={(monaco: Monaco) => registerMonacoTheme(monaco)}
      onMount={handleMount}
      language="sql"
      value={value}
      onChange={(next) => onChange(next ?? "")}
      options={{ automaticLayout: true, minimap: { enabled: false }, fontSize: 13, tabSize: 2, scrollBeyondLastLine: false, wordWrap: "on", ariaLabel: "SQL 编辑器" }}
    />
  )
}
