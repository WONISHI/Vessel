import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build, createServer } from "vite"
import { expect, it } from "vitest"
import { plyrAssetsPlugin } from "../../src/shared/plyr-assets-plugin"

function expectAssets(source: string) {
  // The player must stay a string; no optimized JS dependency or runtime import.
  expect(source).toContain("Plyr")
  expect(source).toContain(".plyr")
  expect(source).toContain("<svg")
  expect(source).not.toContain("/.vite/deps/")
  expect(source).not.toMatch(/\bimport\s/)
}

it("serves offline player assets as a virtual text module without dependency optimization", async () => {
  const server = await createServer({ configFile: false, plugins: [plyrAssetsPlugin()], server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const result = await server.transformRequest("virtual:vessel-plyr-assets")
    expect(result).toBeTruthy()
    expectAssets(result!.code)
    for (const name of ["script", "css", "sprite"]) expect(result!.code).toContain(`export const ${name} =`)
  } finally { await server.close() }
})

it("bundles the same assets offline in production", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-plyr-"))
  try {
    const entry = join(root, "entry.js")
    await writeFile(entry, 'export { script, css, sprite } from "virtual:vessel-plyr-assets"')
    const result = await build({ configFile: false, root, logLevel: "silent", plugins: [plyrAssetsPlugin()], build: { write: false, minify: false, lib: { entry, formats: ["es"] } } })
    const output = (Array.isArray(result) ? result[0] : result) as { output: { type: string; code?: string }[] }
    expectAssets(output.output.find(chunk => chunk.type === "chunk")!.code!)
  } finally { await rm(root, { recursive: true, force: true }) }
})
