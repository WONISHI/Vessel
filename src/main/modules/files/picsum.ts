import { BrowserWindow, dialog, net, type WebContents } from "electron"
import { randomUUID } from "node:crypto"
import { mkdtemp, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { normalizePicsum, picsumURL, type PicsumImage } from "../../../shared/picsum"

export async function generatePicsumImage(value: unknown): Promise<PicsumImage> {
  const spec = normalizePicsum(value)
  const response = await net.fetch(picsumURL(spec, randomUUID()), { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error(`图片获取失败（HTTP ${response.status}）`)
  const mime = response.headers.get("content-type")?.split(";")[0]
  if (mime !== "image/jpeg" && mime !== "image/webp") throw new Error("图片服务未返回有效图片")
  const data = Buffer.from(await response.arrayBuffer())
  if (data.length > 30_000_000) throw new Error("图片超过 30 MB，请缩小尺寸")
  return { name: `picsum-${spec.width}x${spec.height}.${mime === "image/webp" ? "webp" : "jpg"}`, src: `data:${mime};base64,${data.toString("base64")}` }
}

export async function exportPicsumImages(host: WebContents, images: PicsumImage[]): Promise<string | null> {
  if (!Array.isArray(images) || !images.length || images.length > 100) throw new Error("请选择 1–100 张图片")
  const decoded = images.map(image => {
    if (typeof image?.src !== "string" || image.src.length > 40_000_100) throw new Error("图片数据无效")
    const match = /^data:image\/(jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image.src)
    if (!match) throw new Error("图片数据无效")
    return { bytes: Buffer.from(match[2], "base64"), extension: match[1] === "jpeg" ? "jpg" : "webp" }
  })
  const owner = BrowserWindow.fromWebContents(host)
  const options = { title: "选择图片导出目录", properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[] }
  const picked = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  if (picked.canceled || !picked.filePaths[0]) return null
  const directory = await mkdtemp(join(picked.filePaths[0], "picsum-"))
  for (const [index, image] of decoded.entries()) await writeFile(join(directory, `picsum-${String(index + 1).padStart(3, "0")}.${image.extension}`), image.bytes, { flag: "wx" })
  return directory
}
