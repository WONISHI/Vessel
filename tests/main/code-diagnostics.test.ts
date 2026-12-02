import { expect, it } from "vitest"
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { diagnoseCode } from "@main/diagnostics/code-diagnostics-worker"
import { diagnoseProject } from "@main/diagnostics/project-code-diagnostics"
it("resolves package exports with project NodeNext settings and still reports real errors", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-types-"))
  try {
    const dependency = join(root, "node_modules/@fixture/graph")
    await mkdir(dependency, { recursive: true })
    await writeFile(join(root, "package.json"), '{"type":"module"}')
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext", strict: true, skipLibCheck: true } }))
    await writeFile(join(dependency, "package.json"), JSON.stringify({ name: "@fixture/graph", type: "module", exports: { "./prebuilt": { types: "./prebuilt.d.ts" } } }))
    await writeFile(join(dependency, "prebuilt.d.ts"), "export declare function createAgent(): number;")
    const path = join(root, "index.ts")
    await writeFile(path, "")
    const source = 'import { createAgent } from "@fixture/graph/prebuilt"; const answer: number = createAgent();'
    expect(diagnoseCode(path, source)).toEqual([])
    expect(diagnoseCode(path, source + "\nconst broken: string = answer;").some((error) => error.code === 2322)).toBe(true)
    expect(diagnoseCode(path, 'import { missing } from "missing-package";').some((error) => error.code === 2307)).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it("maps Vue script and template errors, scans closed TSX files, and checks in-memory edits", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-project-types-"))
  try {
    const app = join(root, "app")
    await mkdir(app)
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ files: [], references: [{ path: "./app/types.json" }] }))
    await writeFile(join(app, "types.json"), JSON.stringify({ compilerOptions: { strict: true, jsx: "preserve", skipLibCheck: true }, include: ["*.ts", "*.tsx", "*.vue"] }))
    const vue = join(app, "audit.vue")
    const tsx = join(app, "closed.tsx")
    const source = '<script setup lang="ts">\nconst name: string = 1\n</script>\n<template>{{ "example".missing }}</template>\n'
    await writeFile(vue, source)
    await writeFile(tsx, 'export const closed: string = 123\n')
    const scan = diagnoseProject({ root, documents: [] })
    expect(scan.configurationErrors).toEqual([])
    expect(scan.files.find(file => file.path === vue)?.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 2322, startLineNumber: 2, startColumn: 7 }),
      expect.objectContaining({ startLineNumber: 4, message: expect.stringContaining("missing") })
    ]))
    expect(scan.files.find(file => file.path === tsx)?.diagnostics).toEqual([expect.objectContaining({ code: 2322 })])
    const fixed = source.replace('= 1', '= "已修复"').replace('.missing', '.length')
    expect(diagnoseProject({ root, path: vue, documents: [{ path: vue, content: fixed }] }).files).toEqual([])
    expect(diagnoseProject({ root, documents: [{ path: vue, content: fixed }] }).files.map(file => file.path)).toEqual([tsx])
  } finally { await rm(root, { recursive: true, force: true }) }
}, 20_000)
