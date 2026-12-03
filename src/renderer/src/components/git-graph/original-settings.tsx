import { useState } from "react"
import { schema } from "virtual:vessel-original-git-graph"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/** Replaces VS Code's external Settings editor; all original extension settings remain available. */
export function OriginalGraphSettings({ initial, onSave }: { initial: Record<string, unknown>; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [query, setQuery] = useState("")
  const [draft, setDraft] = useState(() => Object.fromEntries(Object.entries(initial).map(([key, value]) => [key, JSON.stringify(value)])))
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const update = (key: string, value: string) => setDraft(previous => ({ ...previous, [key]: value }))
  return <form className="flex h-full min-h-0 flex-col gap-3" onSubmit={event => {
    event.preventDefault(); setError("")
    let settings: Record<string, unknown>
    try { settings = Object.fromEntries(Object.entries(draft).map(([key, value]) => { try { return [key, JSON.parse(value)] } catch { throw new Error(`${key}: 请输入有效的 JSON 值`) } })) }
    catch (reason) { setError(String(reason)); return }
    setSaving(true); void onSave(settings).catch(reason => setError(String(reason))).finally(() => setSaving(false))
  }}>
    <Input aria-label="搜索 Git Graph 设置" placeholder="搜索 Git Graph 设置…" value={query} onChange={event => setQuery(event.target.value)} />
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-3">
      {Object.entries(schema).filter(([name, item]) => !item.deprecationMessage && `${name} ${item.description ?? item.markdownDescription ?? ""}`.toLowerCase().includes(query.toLowerCase())).map(([name, item]) => {
        const key = name.replace(/^git-graph\./, ""), type = item.type
        const text = draft[key] ?? JSON.stringify(item.default ?? null)
        let value: any; try { value = JSON.parse(text) } catch { value = text }
        return <label className="block space-y-1 text-xs" key={name}>
          <strong className="block">{key}</strong><span className="block text-muted-foreground">{item.description ?? item.markdownDescription}</span>
          {type === "boolean" ? <input type="checkbox" aria-label={key} checked={!!value} onChange={event => update(key, JSON.stringify(event.target.checked))} />
            : item.enum ? <select aria-label={key} className="h-8 max-w-full rounded border bg-background px-2" value={JSON.stringify(value)} onChange={event => update(key, event.target.value)}>{item.enum.map(option => <option key={JSON.stringify(option)} value={JSON.stringify(option)}>{String(option)}</option>)}</select>
              : type === "string" ? <Input aria-label={key} value={String(value ?? "")} onChange={event => update(key, JSON.stringify(event.target.value))} />
                : type === "number" || type === "integer" ? <Input aria-label={key} type="number" value={text} onChange={event => update(key, event.target.value)} />
                  : <textarea aria-label={key} className="min-h-20 w-full rounded border bg-background p-2 font-mono" value={text} onChange={event => update(key, event.target.value)} />}
        </label>
      })}
    </div>
    {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
    <Button type="submit" disabled={saving} className="self-end">{saving ? "保存中…" : "保存并重新加载 Git Graph"}</Button>
  </form>
}
