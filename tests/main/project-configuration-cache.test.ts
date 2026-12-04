import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { prepareProject } from "@main/diagnostics/project-code-diagnostics"
import { invalidateProjectConfigurations } from "@main/diagnostics/project-configuration-cache"

it("reuses project roots while updating buffers, invalidates inherited configuration and file lists", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-config-cache-"))
  try {
    const path = join(root, "a.ts"), base = join(root, "base.json")
    await writeFile(path, "export const a = 1")
    await writeFile(base, JSON.stringify({ compilerOptions: { strict: true } }))
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ extends: "./base.json", include: ["*.ts"] }))
    const first = prepareProject({ root, path, documents: [] })
    const warm = prepareProject({ root, path, documents: [{ path, content: "export const a = 2" }] })
    expect(warm.contexts).toBe(first.contexts)
    expect([...warm.documents.values()]).toEqual(["export const a = 2"])
    await writeFile(base, JSON.stringify({ compilerOptions: { strict: false, target: "ES2022" } }))
    const changed = prepareProject({ root, path, documents: [] })
    expect(changed.contexts).not.toBe(first.contexts)
    expect(changed.contexts[0].options.strict).toBe(false)
    const added = join(root, "b.ts")
    await writeFile(added, "export const b = 1")
    invalidateProjectConfigurations()
    expect(prepareProject({ root, path, documents: [] }).contexts[0].rootNames).toContain(added)
  } finally { invalidateProjectConfigurations(); await rm(root, { recursive: true, force: true }) }
})
