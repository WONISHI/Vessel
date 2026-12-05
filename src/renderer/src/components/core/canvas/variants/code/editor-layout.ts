import type { editor } from "monaco-editor"

/** Resize the existing editor once per frame; transient hidden geometry must not clear its minimap. */
export function observeCodeEditorLayout(instance: editor.IStandaloneCodeEditor, container: HTMLElement) {
  let frame = 0
  let disposed = false
  let width = 0
  let height = 0
  const layout = () => {
    frame = 0
    if (disposed) return
    const nextWidth = container.clientWidth
    const nextHeight = container.clientHeight
    if (nextWidth <= 0 || nextHeight <= 0 || (nextWidth === width && nextHeight === height)) return
    width = nextWidth
    height = nextHeight
    instance.layout({ width, height })
  }
  const schedule = () => {
    if (!disposed && !frame) frame = requestAnimationFrame(layout)
  }
  const observer = new ResizeObserver(schedule)
  observer.observe(container)
  layout()
  return { dispose() {
    disposed = true
    observer.disconnect()
    cancelAnimationFrame(frame)
  } }
}
