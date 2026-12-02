import { expect, it, vi } from "vitest"
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expandPicsumConfig, normalizePicsum, picsumURL } from "../../src/shared/picsum"
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), pick: vi.fn() }))
vi.mock("electron", () => ({ net: { fetch: mocks.fetch }, BrowserWindow: { fromWebContents: () => null }, dialog: { showOpenDialog: mocks.pick } }))
import { exportPicsumImages, generatePicsumImage } from "@main/modules/files/picsum"

it("builds official Picsum URLs with fixed seeds, IDs, effects and random cache keys", () => {
  const url = new URL(picsumURL({ width: 320, height: 240, seed: "图片 test", grayscale: true, blur: 3, format: "webp" }, "nonce"))
  expect(decodeURIComponent(url.pathname)).toBe("/seed/图片 test/320/240.webp")
  expect(url.searchParams.has("grayscale")).toBe(true)
  expect(url.searchParams.get("blur")).toBe("3")
  expect(url.searchParams.has("random")).toBe(false)
  expect(picsumURL({ width: 100, height: 100, id: "237" }, "nonce")).toBe("https://picsum.photos/id/237/100/100.jpg")
  expect(new URL(picsumURL({}, "different")).searchParams.get("random")).toBe("different")
})
it("expands mixed configuration in order and rejects invalid or excessive batches", () => {
  const jobs = expandPicsumConfig({ images: [{ width: 320, height: 240, count: 2, seed: "sample" }, { id: "237" }] })
  expect(jobs.map(job => job.seed)).toEqual(["sample-1", "sample-2", undefined])
  expect(jobs[2].id).toBe("237")
  for (const value of [{ images: [] }, { images: [{ count: 100 }, { count: 1 }] }, { images: [{ width: 0 }] }, { images: [{ blur: 11 }] }, { images: [{ grayscale: "true" }] }]) expect(() => expandPicsumConfig(value)).toThrow()
  expect(() => normalizePicsum({ seed: "seed", id: "1" })).toThrow()
  expect(() => normalizePicsum({ seed: ".." })).toThrow()
})
it("loads image bytes through Electron networking and rejects non-image/error responses", async () => {
  mocks.fetch.mockResolvedValueOnce(new Response(new Uint8Array([255, 216, 255]), { headers: { "content-type": "image/jpeg" } }))
  expect(await generatePicsumImage({ width: 120, height: 80 })).toEqual({ name: "picsum-120x80.jpg", src: "data:image/jpeg;base64,/9j/" })
  mocks.fetch.mockResolvedValueOnce(new Response("error", { status: 503 }))
  await expect(generatePicsumImage({})).rejects.toThrow("503")
  mocks.fetch.mockResolvedValueOnce(new Response("not an image", { headers: { "content-type": "text/html" } }))
  await expect(generatePicsumImage({})).rejects.toThrow("有效图片")
})

it("exports to a fresh subdirectory with safe unique filenames and respects cancellation", async () => {
  const root = await mkdtemp(join(tmpdir(), "picsum-export-test-"))
  try {
    mocks.pick.mockResolvedValueOnce({ canceled: false, filePaths: [root] })
    const image = { name: "../../unsafe.jpg", src: "data:image/jpeg;base64,/9j/" }
    const directory = await exportPicsumImages({} as any, [image, image])
    expect(await readdir(directory!)).toEqual(["picsum-001.jpg", "picsum-002.jpg"])
    expect(await readFile(join(directory!, "picsum-001.jpg"))).toEqual(Buffer.from([255, 216, 255]))
    mocks.pick.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    expect(await exportPicsumImages({} as any, [image])).toBeNull()
  } finally { await rm(root, { recursive: true, force: true }) }
})
