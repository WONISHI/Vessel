import { useEffect, useRef, useState } from "react"
import { Download, ImagePlus, LoaderCircle, Upload } from "lucide-react"
import { expandPicsumConfig, type PicsumImage, type PicsumSpec } from "../../../../../shared/picsum"
import { downloadText } from "@vessel/utils/image/operations"
import { NumberField } from "./number-field"
import { Switch } from "@/components/ui/switch"
import { ScrollArea } from "@/components/ui/scroll-area"

type Result = { spec: PicsumSpec; status: "pending" | "loading" | "done" | "error" | "cancelled"; image?: PicsumImage; error?: string }
const template = { images: [{ width: 800, height: 600, count: 3, seed: "vessel", format: "jpg", grayscale: false, blur: 0 }, { width: 400, height: 400, id: "237", format: "webp" }] }

export function PicsumGenerator({ onUse }: { onUse: (file: File) => Promise<void> }) {
  const [spec, setSpec] = useState<PicsumSpec>({ width: 800, height: 600, count: 1, seed: "", id: "", blur: 0, grayscale: false, format: "jpg" })
  const [config, setConfig] = useState<{ name: string; jobs: PicsumSpec[] }>()
  const [rows, setRows] = useState<Result[]>([])
  const [busy, setBusy] = useState(false)
  const [using, setUsing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState("")
  const [exported, setExported] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => { active.current?.abort(); active.current = undefined }, [])
  const patch = (value: Partial<PicsumSpec>) => setSpec(previous => ({ ...previous, ...value }))
  const completed = rows.flatMap(row => row.image ? [row.image] : [])
  const cancel = () => {
    active.current?.abort()
    active.current = undefined
    setBusy(false)
    setRows(previous => previous.map(row => row.status === "pending" || row.status === "loading" ? { ...row, status: "cancelled" } : row))
  }
  const generate = async () => {
    setError(""); setExported("")
    let jobs: PicsumSpec[]
    try { jobs = config?.jobs ?? expandPicsumConfig([spec]) } catch (reason) { setError((reason as Error).message); return }
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setRows(jobs.map(spec => ({ spec, status: "pending" })))
    let next = 0
    const update = (index: number, value: Partial<Result>) => {
      if (active.current === controller && !controller.signal.aborted) setRows(previous => previous.map((row, n) => n === index ? { ...row, ...value } : row))
    }
    const worker = async () => {
      while (!controller.signal.aborted && next < jobs.length) {
        const index = next++
        update(index, { status: "loading" })
        try {
          const image = await window.electronAPI.generatePicsumImage(jobs[index])
          update(index, { status: "done", image: { ...image, name: `${String(index + 1).padStart(3, "0")}-${image.name}` } })
        } catch (reason) { update(index, { status: "error", error: reason instanceof Error ? reason.message : String(reason) }) }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, worker))
    if (active.current === controller) { active.current = undefined; setBusy(false) }
  }
  const importImage = async (image: PicsumImage) => {
    setUsing(true); setError("")
    try {
      const comma = image.src.indexOf(",")
      const mime = image.src.slice(5, image.src.indexOf(";"))
      const bytes = Uint8Array.from(atob(image.src.slice(comma + 1)), char => char.charCodeAt(0))
      await onUse(new File([bytes], image.name, { type: mime }))
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setUsing(false) }
  }
  return <section className="picsum-generator" aria-label="生成图片">
    <ScrollArea className="picsum-results-scroll">
      <div className="picsum-results-toolbar">
        <div><h2>生成图片</h2><p>使用 Lorem Picsum 获取照片，可继续编辑或下载</p></div>
        <button className="image-button" disabled={!completed.length || busy || exporting} onClick={async () => {
          setExporting(true); setError("")
          try { const path = await window.electronAPI.exportPicsumImages(completed); if (path) setExported(`已导出 ${completed.length} 张图片到 ${path}`) }
          catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
          finally { setExporting(false) }
        }}><Download />{exporting ? "导出中…" : "批量导出"}</button>
      </div>
      <p className="picsum-progress" role="status">{rows.length ? `${completed.length} / ${rows.length} 张已生成${busy ? " · 生成中…" : ""}` : "设置图片尺寸，或导入配置开始批量生成"}</p>
      {error && <p className="picsum-error" role="alert">{error}</p>}
      {exported && <p className="picsum-progress">{exported}</p>}
      <div className="picsum-grid">{rows.map((row, index) => <article className="picsum-card" key={index}>
        <div className="picsum-thumbnail">{row.image ? <img src={row.image.src} alt={`生成图片 ${index + 1}`} /> : <span>{row.status === "error" ? row.error : row.status === "cancelled" ? "已取消" : row.status === "loading" ? <><LoaderCircle className="animate-spin" />正在生成…</> : "等待生成"}</span>}</div>
        <p>#{index + 1} · {row.spec.width} × {row.spec.height} · {row.spec.format?.toUpperCase()}</p>
        {row.image && <div className="picsum-card-actions"><button className="image-button" disabled={using} onClick={() => void importImage(row.image!)}>导入编辑器</button><a className="image-button" href={row.image.src} download={row.image.name}><Download />下载</a></div>}
      </article>)}</div>
    </ScrollArea>
    <ScrollArea className="picsum-controls"><div className="image-settings-content">
      <h2>生成设置</h2>
      <fieldset disabled={busy || using}>
        <div className="picsum-config-actions">
          <button className="image-button" onClick={() => input.current?.click()}><Upload />导入配置</button>
          <button className="image-button" onClick={() => downloadText(JSON.stringify(template, null, 2), "picsum-config.json")}>配置模板</button>
        </div>
        <input ref={input} type="file" accept=".json,application/json" hidden aria-label="导入图片生成配置" onChange={async event => {
          const file = event.target.files?.[0]; event.target.value = ""
          if (!file) return
          try {
            if (file.size > 1_000_000) throw new Error("请选择 1 MB 以内的 JSON 配置文件")
            const jobs = expandPicsumConfig(JSON.parse((await file.text()).replace(/^\uFEFF/, "")))
            setConfig({ name: file.name, jobs }); setError("")
          } catch (reason) { setError(`配置导入失败：${reason instanceof Error ? reason.message : String(reason)}`) }
        }} />
        {config ? <div className="picsum-config-summary"><p>{config.name} · {config.jobs.length} 张图片</p><button className="image-button" onClick={() => setConfig(undefined)}>改用手动设置</button></div> : <>
          <div className="image-control-row"><NumberField label="宽度（px）" value={spec.width} min={1} max={5000} onChange={width => patch({ width })} /><NumberField label="高度（px）" value={spec.height} min={1} max={5000} onChange={height => patch({ height })} /></div>
          <NumberField label="生成数量" value={spec.count ?? 1} min={1} max={100} onChange={count => patch({ count })} />
          <label className="image-field">固定种子<input value={spec.seed} placeholder="留空随机生成" onChange={event => patch({ seed: event.target.value, id: "" })} /></label>
          <label className="image-field">图片 ID<input value={spec.id} placeholder="例如 237，可选" onChange={event => patch({ id: event.target.value, seed: "" })} /></label>
          <label className="image-field">图片格式<select value={spec.format} onChange={event => patch({ format: event.target.value as "jpg" | "webp" })}><option value="jpg">JPEG</option><option value="webp">WebP</option></select></label>
          <label className="image-switch">灰度图片<Switch checked={spec.grayscale} onCheckedChange={grayscale => patch({ grayscale })} /></label>
          <NumberField label="模糊程度（0 为关闭，1–10）" value={spec.blur ?? 0} min={0} max={10} onChange={blur => patch({ blur })} />
          <p className="picsum-hint">种子可重复获取同一张图片；批量时自动添加序号。同一 ID 始终返回同一张图片。</p>
        </>}
      </fieldset>
      <button className="image-button image-primary picsum-generate" disabled={busy || using} onClick={() => void generate()}><ImagePlus />{busy ? "生成中…" : config ? "按配置批量生成" : "生成图片"}</button>
      {busy && <button className="image-button" onClick={cancel}>停止生成</button>}
      <p className="picsum-hint">需要联网 · 单次最多 100 张 · <a href="https://picsum.photos/" target="_blank" rel="noreferrer">Lorem Picsum</a></p>
    </div></ScrollArea>
  </section>
}
