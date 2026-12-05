import { documentSession, waitForDocumentWrites, writeDocument } from "@/components/core/canvas/session/document-session"
import { codeLanguage } from "@/components/core/canvas/variants/code/language"
import { useDirectoryWatch, useExternalContent } from "@/components/workspace/hooks/file-changes"
import { TransitTextEditor } from "@/components/transit/text-editor"
import { useEffect, useRef, useState } from "react"

async function waitForCleanSave(path: string) {
  await waitForDocumentWrites(path)
  if (documentSession(path).draft !== undefined) throw new Error("保留未保存的草稿")
}

/** Reuse workspace save sessions so switching/closing a preview never drops failed writes. */
export function TransitTextFileEditor({ path, root, initialContent, onChange }: { path: string; root: string; initialContent: string; onChange?: (content: string) => void }) {
  const [content, setContent] = useState(() => documentSession(path).draft ?? initialContent)
  const [status, setStatus] = useState(() => documentSession(path).error ? `保存失败：${documentSession(path).error}（草稿已保留）` : "自动保存到原文件")
  const [failed, setFailed] = useState(() => Boolean(documentSession(path).error))
  const revision = useRef(0)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useDirectoryWatch(root)
  useExternalContent(path, content, value => {
    setContent(value); setStatus("已从磁盘更新"); setFailed(false); onChange?.(value)
  }, waitForCleanSave)
  const save = (value: string) => {
    const request = ++revision.current
    setStatus("正在保存…"); setFailed(false)
    void writeDocument(path, value).then(() => {
      if (mounted.current && revision.current === request) setStatus("已保存到原文件")
    }, error => {
      if (mounted.current && revision.current === request) { setStatus(`保存失败：${String(error)}（草稿已保留）`); setFailed(true) }
    })
  }
  return <TransitTextEditor value={content} language={codeLanguage(path) || "plaintext"} label="中转站文件编辑器" canvasClass="transit-file-canvas" status={status} failed={failed}
    onChange={value => { if (value !== content) { setContent(value); onChange?.(value); save(value) } }} onSave={() => save(content)} />
}
