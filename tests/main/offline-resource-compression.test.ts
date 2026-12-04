import { createRequire } from "node:module"
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brotliCompressSync, gzipSync } from "node:zlib"
import { expect, it, vi } from "vitest"
import { readOfficeResource } from "@main/office/read-office-resource"
import { installBundledGzipFetch } from "@/lib/image/bundled-gzip-fetch"
const require = createRequire(import.meta.url)
const { packOfflineResources, verifyOfflineResources } = require("../../scripts/pack-offline-resources.cjs")

it("stages lossless resources, preserves source files and licences, rejects corruption and duplicate raw copies", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-lossless-pack-"))
  try {
    const source = join(root, "source"), packed = join(root, "packed")
    await mkdir(source)
    const script = Buffer.from("const value = 1;\n".repeat(4000)), licence = "Copyright fixture\n".repeat(400)
    await writeFile(join(source, "engine.js"), script)
    await writeFile(join(source, "LICENSE.txt"), licence)
    await writeFile(join(source, "ignored.map"), "not runtime")
    const manifest = await packOfflineResources(source, packed, { include: (file: string) => !file.endsWith(".map") })
    expect(manifest.files["engine.js"].encoding).toBe("br")
    expect(await readFile(join(source, "engine.js"))).toEqual(script)
    expect(await readOfficeResource(packed, join(packed, "engine.js"))).toEqual(script)
    expect(await readFile(join(packed, "LICENSE.txt"), "utf8")).toBe(licence)
    expect(await readdir(packed)).not.toContain("ignored.map")
    expect((await verifyOfflineResources(packed)).storedBytes).toBeLessThan(manifest.originalBytes)
    await writeFile(join(packed, "engine.js"), script)
    await expect(verifyOfflineResources(packed)).rejects.toThrow("Duplicate raw")
    await rm(join(packed, "engine.js"))
    await writeFile(join(packed, "engine.js.br"), "corrupted")
    await expect(verifyOfflineResources(packed)).rejects.toThrow("corrupted")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("reads raw development assets and rejects compressed symlinks escaping the Office root", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-office-asset-"))
  try {
    const assets = join(root, "office")
    await mkdir(assets)
    await writeFile(join(assets, "plain.js"), "plain")
    expect((await readOfficeResource(assets, join(assets, "plain.js"))).toString()).toBe("plain")
    await writeFile(join(root, "outside.br"), brotliCompressSync(Buffer.from("private")))
    await symlink(join(root, "outside.br"), join(assets, "escape.js.br"))
    await expect(readOfficeResource(assets, join(assets, "escape.js"))).rejects.toThrow("outside its root")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("decodes model chunks exactly, leaves manifests and unrelated fetches alone, and restores fetch after use", async () => {
  const name = "a".repeat(64), original = Buffer.from("model-weights\0你好".repeat(400))
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : input.toString()
    return new Response(url.endsWith(".gz") ? gzipSync(original) : "metadata", { headers: { "content-type": "application/octet-stream", "content-length": "123" } })
  })
  const scope = { fetch: fetch as typeof globalThis.fetch }
  const restore = installBundledGzipFetch("file:///assets/model/", scope)
  try {
    const response = await scope.fetch(`file:///assets/model/${name}`)
    expect(Buffer.from(await response.arrayBuffer())).toEqual(original)
    expect(fetch.mock.calls[0][0]).toBe(`file:///assets/model/${name}.gz`)
    expect(response.headers.has("content-length")).toBe(false)
    await scope.fetch("file:///assets/model/resources.json")
    await scope.fetch(`https://other.test/${name}`)
    expect(fetch.mock.calls[1][0]).toBe("file:///assets/model/resources.json")
    expect(fetch.mock.calls[2][0]).toBe(`https://other.test/${name}`)
  } finally { restore() }
  expect(scope.fetch).toBe(fetch)
})
