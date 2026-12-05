import "@/components/core/canvas/variants/code/monaco"
import { registerMonacoTheme } from "@/components/core/canvas/variants/code/theme"
import { useMonacoTheme } from "@/features/editor-appearance/use-monaco-theme"
import Editor from "@monaco-editor/react"
import { Save } from "lucide-react"
import { useEffect, useLayoutEffect, useRef } from "react"
import { transitSaveEvent } from "./save-command"

/** Shared editing surface for files and clipboard fragments, with visible save feedback. */
export function TransitTextEditor({ value, language, label, status, failed, canvasClass, onChange, onSave }: {
  value: string; language: string; label: string; status: string; failed?: boolean; canvasClass: string
  onChange: (value: string) => void; onSave: () => void
}) {
  const theme = useMonacoTheme()
  const host = useRef<HTMLDivElement>(null)
  const latestSave = useRef(onSave)
  useLayoutEffect(() => { latestSave.current = onSave }, [onSave])
  useEffect(() => {
    const node = host.current
    const save = (event: Event) => { event.preventDefault(); latestSave.current() }
    node?.addEventListener(transitSaveEvent, save)
    return () => { node?.removeEventListener(transitSaveEvent, save); window.dispatchEvent(new Event("vessel:file-menu-refresh")) }
  }, [])
  return <div ref={host} data-transit-text-editor className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    onFocusCapture={() => window.dispatchEvent(new Event("vessel:file-menu-refresh"))}
    onBlurCapture={() => queueMicrotask(() => window.dispatchEvent(new Event("vessel:file-menu-refresh")))}
    onKeyDownCapture={event => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s" && !event.nativeEvent.isComposing) {
        event.preventDefault(); event.stopPropagation(); if (!event.repeat) onSave()
      }
    }}>
    <div className={`${canvasClass} relative min-h-0 min-w-0 flex-1 overflow-hidden`} style={{ flexBasis: 0 }}>
      <Editor wrapperProps={{ style: { position: "absolute", inset: 0, display: "flex", width: "100%", height: "100%" } }} height="100%" value={value} language={language} theme={theme} beforeMount={registerMonacoTheme}
        onChange={value => { if (value !== undefined) onChange(value) }}
        options={{ readOnly: false, domReadOnly: false, automaticLayout: true, minimap: { enabled: false }, fontSize: 12, lineHeight: 19, tabSize: 2, wordWrap: "on", scrollBeyondLastLine: false, padding: { top: 12 }, ariaLabel: label }} />
    </div>
    <div className="transit-edit-status">
      <span role={failed ? "alert" : "status"} className={failed ? "text-red-600" : undefined}>{status}</span>
      <button type="button" className="transit-bar-item" aria-label="保存中转内容" data-title="保存（Ctrl/Command+S）" onClick={onSave}><Save /><span>{failed ? "重试保存" : "保存"}</span></button>
    </div>
  </div>
}
