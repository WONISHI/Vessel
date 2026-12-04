import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { getFileBaseline } from "@main/modules/git/file-baseline"

it("reads HEAD across working/staged edits and commits, while excluding ignored files and escaped symlinks", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-git-baseline-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" })
  try {
    git("init", "-q"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.com")
    await mkdir(join(root, "src"))
    const file = join(root, "src", "组件 [1]:test.ts")
    await writeFile(file, "const original = 1\n")
    git("add", "."); git("commit", "-qm", "initial")
    await writeFile(file, "const modified = 2\n")
    expect(await getFileBaseline(root, file)).toBe("const original = 1\n")
    git("add", ".")
    expect(await getFileBaseline(join(root, "src"), file)).toBe("const original = 1\n")
    git("commit", "-qm", "update")
    expect(await getFileBaseline(root, file)).toBe("const modified = 2\n")
    const added = join(root, "new.ts")
    await writeFile(added, "new")
    expect(await getFileBaseline(root, added)).toBe("")
    git("add", "new.ts")
    expect(await getFileBaseline(root, added)).toBe("")
    await writeFile(join(root, ".gitignore"), "ignored.ts\n")
    await writeFile(join(root, "ignored.ts"), "ignore")
    expect(await getFileBaseline(root, join(root, "ignored.ts"))).toBeNull()
    await mkdir(join(root, "outside"))
    await writeFile(join(root, "outside", "external.ts"), "outside")
    await symlink(join(root, "outside", "external.ts"), join(root, "src", "escape.ts"))
    await expect(getFileBaseline(join(root, "src"), join(root, "src", "escape.ts"))).rejects.toThrow("当前项目")
    await expect(getFileBaseline(root, join(root, ".git", "HEAD"))).rejects.toThrow("当前项目")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("handles new repositories, ordinary folders and binary committed content without false changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-git-new-baseline-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" })
  const file = join(root, "new.ts")
  try {
    await writeFile(file, "new")
    expect(await getFileBaseline(root, file)).toBeNull()
    git("init", "-q"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.com")
    expect(await getFileBaseline(root, file)).toBe("")
    git("add", ".")
    expect(await getFileBaseline(root, file)).toBe("")
    await writeFile(file, "binary\0content")
    git("add", "."); git("commit", "-qm", "binary")
    expect(await getFileBaseline(root, file)).toBeNull()
  } finally { await rm(root, { recursive: true, force: true }) }
})
