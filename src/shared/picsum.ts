export interface PicsumSpec { width: number; height: number; count?: number; seed?: string; id?: string; grayscale?: boolean; blur?: number; format?: "jpg" | "webp" }
export interface PicsumImage { name: string; src: string }

export function normalizePicsum(value: unknown): PicsumSpec {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("每项图片配置必须是对象")
  const item = value as Record<string, unknown>
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const number = item[key] ?? fallback
    if (typeof number !== "number" || !Number.isInteger(number) || number < min || number > max) throw new Error(`${key} 必须是 ${min}–${max} 的整数`)
    return number
  }
  const text = (key: string) => {
    if (item[key] === undefined || item[key] === "") return undefined
    if (typeof item[key] !== "string" || (item[key] as string).length > 200) throw new Error(`${key} 必须是 200 字以内的字符串`)
    return (item[key] as string).trim() || undefined
  }
  const seed = text("seed"), id = text("id")
  if (seed === "." || seed === "..") throw new Error("seed 不能为 . 或 ..")
  if (seed && id) throw new Error("seed 和 id 不能同时设置")
  if (id && !/^\d+$/.test(id)) throw new Error("图片 ID 必须是数字字符串")
  if (item.grayscale !== undefined && typeof item.grayscale !== "boolean") throw new Error("grayscale 必须是布尔值")
  if (item.format !== undefined && item.format !== "jpg" && item.format !== "webp") throw new Error("format 仅支持 jpg 或 webp")
  return { width: integer("width", 800, 1, 5000), height: integer("height", 600, 1, 5000), count: integer("count", 1, 1, 100), blur: integer("blur", 0, 0, 10), seed, id, grayscale: item.grayscale === true, format: item.format as "jpg" | "webp" | undefined ?? "jpg" }
}

export function expandPicsumConfig(value: unknown): PicsumSpec[] {
  const entries = Array.isArray(value) ? value : (value as { images?: unknown } | null)?.images
  if (!Array.isArray(entries) || !entries.length || entries.length > 100) throw new Error("配置需要非空 images 数组，最多生成 100 张图片")
  const results: PicsumSpec[] = []
  entries.forEach((entry, index) => {
    let item: PicsumSpec
    try { item = normalizePicsum(entry) } catch (error) { throw new Error(`第 ${index + 1} 项：${(error as Error).message}`) }
    const count = item.count ?? 1
    if (results.length + count > 100) throw new Error("一次最多生成 100 张图片")
    for (let n = 0; n < count; n++) results.push({ ...item, count: 1, seed: item.seed && count > 1 ? `${item.seed}-${n + 1}` : item.seed })
  })
  return results
}

export function picsumURL(value: unknown, nonce: string): string {
  const item = normalizePicsum(value)
  const prefix = item.id ? `/id/${item.id}` : item.seed ? `/seed/${encodeURIComponent(item.seed)}` : ""
  const url = new URL(`https://picsum.photos${prefix}/${item.width}/${item.height}.${item.format}`)
  if (item.grayscale) url.searchParams.set("grayscale", "")
  if (item.blur) url.searchParams.set("blur", String(item.blur))
  if (!item.id && !item.seed) url.searchParams.set("random", nonce)
  return url.toString()
}
