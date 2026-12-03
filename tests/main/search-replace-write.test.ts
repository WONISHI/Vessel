import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { hashSource, writeProjectEdits } from "@main/files/project-text-edits"

it("allows search replacement in text formats while retaining source-only refactors and stale-file checks", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-search-replace-"))
  const edit = (path: string, before = "needle") => ({ path, content: "new", beforeHash: hashSource(before), diskHash: hashSource(before) })
  try {
    const md = join(root, "file.md"), json = join(root, "package.json")
    await Promise.all([writeFile(md, "needle"), writeFile(json, "needle")])
    await expect(writeProjectEdits(root, [edit(md)])).rejects.toThrow("无效")
    await writeFile(json, "changed")
    await expect(writeProjectEdits(root, [edit(md), edit(json)], true)).rejects.toThrow("文件已变化")
    expect(await readFile(md, "utf8")).toBe("needle")
    await writeProjectEdits(root, [edit(md), edit(json, "changed")], true)
    expect(await Promise.all([readFile(md, "utf8"), readFile(json, "utf8")])).toEqual(["new", "new"])
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("rejects repository metadata, non-UTF8 text and symlink escapes before writing", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-search-boundaries-"))
  const outside = await mkdtemp(join(tmpdir(), "vessel-search-outside-"))
  const edit = (path: string, source: Buffer | string) => ({ path, content: "new", beforeHash: hashSource(source), diskHash: hashSource(source) })
  try {
    await mkdir(join(root, ".git"))
    const metadata = join(root, ".git", "config"), invalid = join(root, "invalid.txt"), target = join(outside, "target.txt"), link = join(root, "link.txt")
    await Promise.all([writeFile(metadata, "needle"), writeFile(invalid, Buffer.from([0xff])), writeFile(target, "needle")])
    await symlink(target, link)
    await expect(writeProjectEdits(root, [edit(metadata, "needle")], true)).rejects.toThrow("当前项目")
    await expect(writeProjectEdits(root, [edit(invalid, Buffer.from([0xff]))], true)).rejects.toThrow("UTF-8")
    await expect(writeProjectEdits(root, [edit(link, "needle")], true)).rejects.toThrow("无效")
    expect(await readFile(target, "utf8")).toBe("needle")
  } finally { await Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]) }
})
