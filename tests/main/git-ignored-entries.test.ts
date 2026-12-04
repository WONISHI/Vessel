import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { filterGitIgnoredEntries } from "@main/modules/welcome/git-ignored-entries"

it("filters Git ignore rules per directory, including nested overrides, tracked matches and unusual names", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-git-ignored-tree-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" })
  const names = async (directory: string) => (await filterGitIgnoredEntries(directory, await readdir(directory, { withFileTypes: true }))).map(entry => entry.name).sort()
  try {
    git("init", "-q")
    await mkdir(join(root, "node_modules"))
    await mkdir(join(root, "src"))
    for (const name of ["tracked.log", "debug.log", "keep.log", "notes.md", "带 空格.txt", "line\nbreak.txt"]) await writeFile(join(root, name), "text")
    git("add", "tracked.log")
    await writeFile(join(root, ".gitignore"), "node_modules/\n*.log\n!keep.log\n带 空格.txt\nline?break.txt\n/src/generated.ts\n")
    for (const name of ["generated.ts", "local.ts", "index.ts", "local.log", "keep.log"]) await writeFile(join(root, "src", name), "text")
    await writeFile(join(root, "src", ".gitignore"), "!generated.ts\nlocal.ts\n!local.log\n")
    const visible = await names(root)
    expect(visible).toEqual(expect.arrayContaining([".gitignore", "src", "keep.log", "notes.md"]))
    for (const name of ["node_modules", "tracked.log", "debug.log", "带 空格.txt", "line\nbreak.txt"]) expect(visible).not.toContain(name)
    expect(await names(join(root, "src"))).toEqual([".gitignore", "generated.ts", "index.ts", "keep.log", "local.log"])
    // Read the rules afresh so editing .gitignore does not require reopening the project.
    await writeFile(join(root, ".gitignore"), "notes.md\n")
    const refreshed = await names(root)
    expect(refreshed).not.toContain("notes.md")
    expect(refreshed).toContain("node_modules")
    expect(refreshed).toContain("debug.log")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("accepts a directory without matching rules and applies repository-local excludes", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-git-info-exclude-"))
  try {
    execFileSync("git", ["init", "-q"], { cwd: root })
    await writeFile(join(root, "visible.ts"), "")
    await writeFile(join(root, "secret.txt"), "")
    const entries = await readdir(root, { withFileTypes: true })
    expect(await filterGitIgnoredEntries(root, entries)).toEqual(entries)
    await writeFile(join(root, ".git", "info", "exclude"), "secret.txt\n")
    expect((await filterGitIgnoredEntries(root, entries)).map(entry => entry.name)).not.toContain("secret.txt")
    expect(await filterGitIgnoredEntries(root, [])).toEqual([])
  } finally { await rm(root, { recursive: true, force: true }) }
})
