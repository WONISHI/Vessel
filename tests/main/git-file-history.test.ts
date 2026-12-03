import { execFileSync } from "node:child_process"
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { getFileHistory } from "@main/modules/git/file-history"
import { GitService } from "@main/modules/git/git-service"

it("pages exact file history newest first, follows renames and reports only that file's line counts", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-file-history-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  const commit = (message: string, index: number) => {
    git("add", "-A")
    execFileSync("git", ["-c", "commit.gpgSign=false", "commit", "--quiet", "-m", message], { cwd: root, env: { ...process.env, GIT_AUTHOR_DATE: `2026-11-0${index}T10:00:00+0800`, GIT_COMMITTER_DATE: `2026-11-0${index}T10:00:00+0800` } })
    return git("rev-parse", "HEAD")
  }
  try {
    git("init", "--quiet", "-b", "main")
    git("config", "user.name", "文件历史测试")
    git("config", "user.email", "history@example.test")
    const original = '旧名称 [x]\t换行\n记录.txt'
    const target = '新名称 [x].txt'
    await writeFile(join(root, original), "one\ntwo\nthree\n")
    const first = commit("创建 | [x] 文件", 1)
    await writeFile(join(root, original), "one\ntwo\nthree\nfour\nfive\n")
    await writeFile(join(root, "unrelated.txt"), "unrelated\n".repeat(20))
    const edit = commit("增加两行", 2)
    await rename(join(root, original), join(root, target))
    const renamed = commit("重命名", 3)
    await writeFile(join(root, target), "one\ntwo\nthree\nfour\nsix\n")
    const latest = commit("替换一行", 4)
    const result = await getFileHistory(root, join(root, target), 2)
    expect(result.hasMore).toBe(true)
    expect(result.commits.map(item => item.hash)).toEqual([latest, renamed])
    expect(result.commits[0]).toMatchObject({ path: target, author: "文件历史测试", email: "history@example.test", message: "替换一行", additions: 1, deletions: 1 })
    expect(result.commits[1]).toMatchObject({ path: target, oldPath: original, additions: 0, deletions: 0 })
    const older = await getFileHistory(root, join(root, target), 2, 2)
    expect(older.hasMore).toBe(false)
    expect(older.commits.map(item => item.hash)).toEqual([edit, first])
    expect(older.commits[0]).toMatchObject({ path: original, additions: 2, deletions: 0 })
    expect(older.commits[1]).toMatchObject({ message: "创建 | [x] 文件", additions: 3, deletions: 0 })
    const service = new GitService()
    expect((await service.getDiff(root, result.commits[0].path, false, latest)).diff).toContain("+six")
    expect((await service.getDiff(root, older.commits[0].path, false, edit)).diff).toContain("+five")
    expect(result.commits[0].timestamp).toBeGreaterThan(older.commits[0].timestamp)
    await writeFile(join(root, "新文件.txt"), "untracked")
    expect((await getFileHistory(root, join(root, "新文件.txt"))).commits).toEqual([])
    await expect(getFileHistory(root, join(root, "..", "outside.txt"))).rejects.toThrow("当前项目")
    await expect(getFileHistory(root, target, 0)).rejects.toThrow("参数")
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("includes file changes introduced by a merge without counting unrelated files", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-file-history-merge-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  try {
    git("init", "--quiet", "-b", "main")
    git("config", "user.name", "Test")
    git("config", "user.email", "test@example.test")
    git("config", "commit.gpgSign", "false")
    await writeFile(join(root, "changed.ts"), "base\n")
    git("add", "."); git("commit", "--quiet", "-m", "root")
    git("checkout", "--quiet", "-b", "incoming")
    await writeFile(join(root, "changed.ts"), "incoming\n")
    await writeFile(join(root, "unrelated.ts"), "unrelated\n".repeat(20))
    git("add", "."); git("commit", "--quiet", "-m", "incoming")
    git("checkout", "--quiet", "main")
    await writeFile(join(root, "local.ts"), "local\n")
    git("add", "."); git("commit", "--quiet", "-m", "local")
    git("merge", "--quiet", "--no-ff", "--no-edit", "incoming")
    const merge = git("rev-parse", "HEAD")
    const history = await getFileHistory(root, join(root, "changed.ts"))
    expect(history.commits.find(commit => commit.hash === merge)).toMatchObject({ additions: 1, deletions: 1, path: "changed.ts" })
    expect(history.commits.at(-1)?.message).toBe("root")
    expect(history.commits.some(commit => commit.message === "local")).toBe(false)
  } finally { await rm(root, { recursive: true, force: true }) }
})

it("handles repositories without commits and binary file history", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-file-history-binary-"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  try {
    git("init", "--quiet", "-b", "main")
    await writeFile(join(root, "image.bin"), Buffer.from([0, 1, 2]))
    expect(await getFileHistory(root, join(root, "image.bin"))).toEqual({ commits: [], hasMore: false })
    git("add", ".")
    git("-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgSign=false", "commit", "--quiet", "-m", "Binary")
    expect((await getFileHistory(root, join(root, "image.bin"))).commits[0]).toMatchObject({ additions: null, deletions: null })
  } finally { await rm(root, { recursive: true, force: true }) }
})
