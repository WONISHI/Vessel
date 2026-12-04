import type { editor } from "monaco-editor"

type SearchEditorModels = Pick<typeof editor, "getModels" | "onDidCreateModel">
let provider: SearchEditorModels | undefined
const listeners = new Set<() => void>()

/** Search must not load Monaco and its language workers merely to display disk results. */
export function setSearchEditorModels(value: SearchEditorModels | undefined) {
  provider = value
  listeners.forEach(listener => listener())
}
export const getSearchEditorModels = () => provider
export function onSearchEditorModels(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
