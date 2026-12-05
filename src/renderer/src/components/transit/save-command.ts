import { useEffect } from "react"

export const transitSaveEvent = "vessel:save-transit-editor"
export function focusedTransitEditor() { return document.activeElement?.closest<HTMLElement>("[data-transit-text-editor]") }
export function saveFocusedTransitEditor() {
  const editor = focusedTransitEditor()
  return Boolean(editor && !editor.dispatchEvent(new Event(transitSaveEvent, { cancelable: true })))
}

/** Standalone windows have no NativeFileMenu bridge; handle their native save here. */
export function useStandaloneTransitSave(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !window.electronAPI?.onFileMenuCommand) return
    const refresh = () => window.electronAPI.updateFileMenu?.({ canCreate: false, hasDocument: false, canSave: Boolean(focusedTransitEditor()), canExport: false, recent: [] })
    const off = window.electronAPI.onFileMenuCommand(command => { if (command === "save") saveFocusedTransitEditor() })
    window.addEventListener("vessel:file-menu-refresh", refresh)
    window.addEventListener("focus", refresh)
    refresh()
    return () => { off(); window.removeEventListener("vessel:file-menu-refresh", refresh); window.removeEventListener("focus", refresh) }
  }, [enabled])
}
