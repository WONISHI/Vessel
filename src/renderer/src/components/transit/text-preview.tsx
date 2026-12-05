import { TransitTextEditor } from "./text-editor"
import { updateTransitText } from "./state"
import { transitTextLanguage } from "./text-language"
import { useState } from "react"

const drafts = new Map<string, string>()

export function TransitTextPreview({ content, itemId }: { content: string; itemId?: string }) {
  const [source, setSource] = useState(content)
  const [value, setValue] = useState(() => (itemId && drafts.get(itemId)) ?? content)
  const [status, setStatus] = useState(() => itemId && drafts.has(itemId) ? "未保存草稿，点击保存重试" : "自动保存到中转站")
  const [failed, setFailed] = useState(() => Boolean(itemId && drafts.has(itemId)))
  if (source !== content) { setSource(content); if (!itemId || !drafts.has(itemId)) setValue(content) }
  const save = (value: string) => {
    if (!itemId) return
    drafts.set(itemId, value)
    try { updateTransitText(itemId, value); drafts.delete(itemId); setStatus("已保存到中转站"); setFailed(false) }
    catch (error) { setStatus(`保存失败：${String(error)}（草稿已保留）`); setFailed(true) }
  }
  return <TransitTextEditor value={value} language={transitTextLanguage(value)} label="中转站文本编辑器" canvasClass="transit-text-canvas" status={status} failed={failed}
    onChange={value => { setValue(value); save(value) }} onSave={() => save(value)} />
}
