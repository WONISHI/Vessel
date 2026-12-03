import Editor from "@monaco-editor/react"
import { monaco } from "@/components/core/canvas/variants/code/monaco"
import { codeLanguage, ensureCodeModelLanguage } from "@/components/core/canvas/variants/code/language"
import { registerMonacoTheme } from "@/components/core/canvas/variants/code/theme"
import { useToolMonacoTheme } from "@/features/editor-appearance/use-monaco-theme"
import { useEditorAppearance } from "@/features/editor-appearance/state"

/** Historical content is read-only and uses the editor's own find/copy commands. */
export default function OriginalGraphFile({ root, hash, path, content }: { root: string; hash: string; path: string; content: string }) {
  const theme = useToolMonacoTheme(), appearance = useEditorAppearance()
  return <div className="vessel-code-editor h-full min-h-0 overflow-hidden">
    <Editor height="100%" path={`inmemory://git-revision/${encodeURIComponent(root)}/${hash}/${path}`} value={content} language={codeLanguage(path)} theme={theme}
      beforeMount={registerMonacoTheme} onMount={editor => { const model = editor.getModel(); if (model) ensureCodeModelLanguage(monaco, model, path); editor.focus() }}
      options={{ readOnly: true, automaticLayout: true, minimap: { enabled: false }, scrollBeyondLastLine: false, fontFamily: appearance.fontFamily, fontSize: appearance.fontSize, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 } }} />
  </div>
}
