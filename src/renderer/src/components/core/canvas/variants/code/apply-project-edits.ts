import type { ProjectFileEdit } from "@vessel/type"
import { lockCodeModels, updateProjectModel } from "@/components/core/canvas/session/code-model"
import { documentSession } from "@/components/core/canvas/session/document-session"
import { monaco } from "./monaco"

export function editProjectText({ before, changes, utf8Bom }: ProjectFileEdit) {
  const output: string[] = []
  let cursor = 0
  for (const { start, length, text } of [...changes].sort((a, b) => a.start - b.start || a.length - b.length)) {
    if (start < cursor || start + length > before.length) throw new Error("语言服务返回了重叠或无效的修改")
    output.push(before.slice(cursor, start), text)
    cursor = start + length
  }
  output.push(before.slice(cursor))
  const content = output.join("")
  return utf8Bom && !content.startsWith("\uFEFF") ? "\uFEFF" + content : content
}

const inProgress = new Set<string>()

/** Save closed files through the same batch, then update any live Monaco models. */
export async function applyProjectEdits(root: string, edits: ProjectFileEdit[], write = window.electronAPI.applyProjectEdits) {
  if (inProgress.has(root)) throw new Error("正在应用另一项项目修改")
  const files = edits.map(edit => {
    const model = monaco.editor.getModel(monaco.Uri.file(edit.path))
    const expected = edit.before.replace(/^\uFEFF/, "")
    if (model && model.getValue() !== expected.replace(/\r\n|\r|\n/g, model.getEOL())) throw new Error(`编辑器内容已变化，请重试：${edit.path}`)
    const { draft } = documentSession(edit.path)
    if (draft !== undefined && draft.replace(/^\uFEFF/, "") !== expected) throw new Error(`未保存内容已变化，请重试：${edit.path}`)
    return { edit, model, version: model?.getVersionId(), draft, content: editProjectText(edit) }
  })
  const unlock = lockCodeModels(files.flatMap(file => file.model ? [file.model] : []), monaco.editor.EditorOption.readOnly)
  inProgress.add(root)
  try {
    await write(root, files.map(({ edit, content }) => ({ path: edit.path, content, beforeHash: edit.beforeHash, diskHash: edit.diskHash })))
    for (const { edit, model, version, draft, content } of files) {
      const session = documentSession(edit.path)
      if (!session.pending && session.draft === draft) { session.draft = undefined; session.error = undefined }
      if (model && !model.isDisposed() && model.getVersionId() === version) updateProjectModel(model, content)
    }
  } finally {
    inProgress.delete(root)
    unlock()
  }
}
