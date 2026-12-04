import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { getFileBlame, getLineBlame } from "@main/modules/git/line-blame"

it("attributes the selected buffer line, including unsaved line shifts and modifications", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-line-blame-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  try {
    git("init", "-q")
    git("config", "user.name", "Test Author")
    git("config", "user.email", "test@example.com")
    await mkdir(join(root, "src"))
    const file = join(root, "src", "file.ts")
    await writeFile(file, "const first = 1\nconst second = 2\n")
    git("add", ".")
    git("commit", "-qm", "Initial subject\n\nFull commit body")
    const first = git("rev-parse", "HEAD")
    await writeFile(file, "const first = 1\nconst second = 3\n")
    git("commit", "-qam", "Change second line")
    const content = "const first = 1\nconst second = 3\n"
    const blame = await getLineBlame(root, file, 1, content)
    expect(blame).toMatchObject({ hash: first, author: "Test Author", email: "test@example.com", message: "Initial subject\n\nFull commit body", uncommitted: false })
    expect(await getLineBlame(root, file, 2, content)).toMatchObject({ hash: git("rev-parse", "HEAD"), message: "Change second line" })
    const snapshot = await getFileBlame(root, file, content)
    const at = (line: number) => {
      const range = snapshot?.ranges.find(range => line >= range.start && line < range.start + range.count)
      return range ? snapshot!.commits[range.commit] : undefined
    }
    expect(at(1)).toMatchObject({ hash: first, message: "Initial subject\n\nFull commit body", author: "Test Author" })
    expect(at(2)).toMatchObject({ hash: git("rev-parse", "HEAD"), message: "Change second line" })
    expect(await getFileBlame(root, file, content, new AbortController().signal)).toEqual(snapshot)
    const cancelled = new AbortController()
    cancelled.abort()
    await expect(getFileBlame(root, file, content, cancelled.signal)).rejects.toThrow()
    const dirty = await getFileBlame(root, file, "// inserted\n" + content)
    expect(dirty?.commits.some(commit => commit.uncommitted)).toBe(true)
    expect(dirty?.ranges.find(range => range.start === 2)).toBeTruthy()
    expect(await getLineBlame(root, file, 2, "// inserted\n" + content)).toMatchObject({ hash: first })
    expect(await getLineBlame(root, file, 1, "// inserted\n" + content)).toMatchObject({ uncommitted: true })
    expect(await getLineBlame(root, file, 1, content.replace("first = 1", "first = 7"))).toMatchObject({ uncommitted: true })
    const untracked = join(root, "untracked.ts")
    await writeFile(untracked, "new")
    expect(await getLineBlame(root, untracked, 1, "new")).toBeNull()
    expect(await getFileBlame(root, untracked, "new")).toBeNull()
    await expect(getFileBlame(join(root, "src"), untracked, "new")).rejects.toThrow("当前项目")
    await expect(getLineBlame(join(root, "src"), untracked, 1, "new")).rejects.toThrow("当前项目")
  } finally { await rm(root, { recursive: true, force: true }) }
})
