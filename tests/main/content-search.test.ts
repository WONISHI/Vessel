vi.mock("@main/settings/settings", () => ({ generalSettings: () => ({ ignoredFiles: "", externalPreview: true }), parseIgnoredPatterns: () => [] }))
import { afterEach, expect, it, vi } from "vitest"
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { rgPath } from "@vscode/ripgrep"
vi.mock("electron", () => ({ BrowserWindow: {}, dialog: {} }))
import { searchContent } from "@main/files/content-search"
const directories: string[] = []
afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "vessel-search-"))
  directories.push(root)
  await mkdir(join(root, ".git"))
  await writeFile(join(root, ".gitignore"), "ignored.txt\n")
  await writeFile(join(root, "code.ts"), "前缀 needle\nNEEDLE word\na.b axb\n")
  await writeFile(join(root, "ignored.txt"), "needle")
  await writeFile(join(root, "binary.bin"), Buffer.from([0, 1, 2, 110, 101, 101, 100, 108, 101]))
  await writeFile(join(root, ".hidden.md"), "needle")
  return root
}
it("searches text recursively, honors ignores, and translates UTF-8 byte offsets to editor columns", async () => {
  const root = await fixture()
  const result = await searchContent({ root, query: "needle" })
  expect(result.matches.map((match) => match.relativePath)).not.toContain("ignored.txt")
  expect(result.matches.map((match) => match.relativePath)).toContain(".hidden.md")
  const match = result.matches.find((match) => match.relativePath === "code.ts" && match.line === 1)!
  expect(match.column).toBe(4)
  expect(match.ranges).toEqual([{ start: 3, end: 9 }])
  expect(result.matches.some((match) => match.relativePath === "binary.bin")).toBe(false)
  expect((await searchContent({ root, query: "needle", includeIgnored: true })).matches.some((match) => match.relativePath === "ignored.txt")).toBe(true)
})
it("supports filters, literal and regex matching, case sensitivity, invalid regex and cancellation", async () => {
  const root = await fixture()
  expect((await searchContent({ root, query: "needle", caseSensitive: true, include: "*.ts" })).matches).toHaveLength(1)
  expect((await searchContent({ root, query: "a.b", include: "*.ts" })).matches[0].ranges).toHaveLength(1)
  expect((await searchContent({ root, query: "a.b", regex: true, include: "*.ts" })).matches).toHaveLength(2)
  expect((await searchContent({ root, query: "needle", exclude: "*.ts,*.md" })).matches).toHaveLength(0)
  await expect(searchContent({ root, query: "[", regex: true })).rejects.toThrow()
  const controller = new AbortController()
  controller.abort()
  await expect(searchContent({ root, query: "needle" }, controller.signal)).rejects.toThrow("取消")
})
it("streams all matches across files when below the result limit", async () => {
  const root = await fixture()
  await writeFile(join(root, "large.txt"), "match\n".repeat(2100))
  await writeFile(join(root, "another.txt"), "match\n".repeat(2100))
  const batches: unknown[][] = []
  const result = await searchContent({ root, query: "match" }, undefined, matches => batches.push(matches))
  expect(result.matches).toHaveLength(4200)
  expect(new Set(result.matches.map(match => match.relativePath)).size).toBe(2)
  expect(result.truncated).toBe(false)
  expect(batches.length).toBeGreaterThan(1)
  expect(batches.every(batch => batch.length <= 1000)).toBe(true)
  expect(batches.flat()).toEqual(result.matches)
})

it("stops at the default result limit and reports the displayed subset accurately", async () => {
  const root = await fixture()
  await writeFile(join(root, "many.txt"), "match\n".repeat(30000))
  const batches: unknown[][] = []
  const result = await searchContent({ root, query: "match" }, undefined, matches => batches.push(matches))
  expect(result.matches).toHaveLength(20000)
  expect(result.truncated).toBe(true)
  expect(batches.flat()).toEqual(result.matches)
})

it("includes evicted open tabs outside the disk budget and streams them without duplicates", async () => {
  const root = await fixture()
  const files = [join(root, "one.open.txt"), join(root, "two.open.txt")]
  for (const file of files) await writeFile(file, "hit hit")
  const options = { root, query: "hit", include: "*.open.txt", maxResults: 3 }
  expect((await searchContent(options)).matches).toHaveLength(3)
  const batches: unknown[][] = []
  const result = await searchContent({ ...options, openFiles: [...files, files[0], "vessel-git-graph:/project"] }, undefined, batch => batches.push(batch))
  expect(result.matches).toHaveLength(4)
  expect(result.matches.map(match => `${match.relativePath}:${match.column}`)).toEqual(["one.open.txt:1", "one.open.txt:5", "two.open.txt:1", "two.open.txt:5"])
  expect(result.truncated).toBe(true)
  expect(batches.flat()).toEqual(result.matches)
})

it("matches VS Code's open-file ignore policy while still applying query filters and scopes", async () => {
  const root = await fixture()
  const opened = join(root, "ignored.txt")
  await writeFile(opened, "hit")
  await writeFile(join(root, "closed.txt"), "hit")
  const options = { root, query: "hit", openFiles: [opened] }
  expect((await searchContent(options)).matches.map(match => match.relativePath).sort()).toEqual(["closed.txt", "ignored.txt"])
  expect((await searchContent({ ...options, exclude: "ignored.txt" })).matches.map(match => match.relativePath)).toEqual(["closed.txt"])
  expect((await searchContent({ ...options, paths: ["closed.txt"] })).matches.map(match => match.relativePath)).toEqual(["closed.txt"])
  expect((await searchContent({ ...options, include: "*.ts" })).matches).toEqual([])
})

it("keeps the per-open-file limit and ignores unrelated or deleted tabs", async () => {
  const root = await fixture()
  const opened = join(root, "dense.open.txt")
  await writeFile(opened, "hit ".repeat(10))
  const result = await searchContent({ root, query: "hit", openFiles: [join(root, "deleted.txt"), join(root, ".git"), "/nonexistent-outside-project.txt", opened], include: "*.open.txt", maxResults: 3 })
  expect(result.matches).toHaveLength(3)
  expect(result.matches.map(match => match.column)).toEqual([1, 5, 9])
  expect(result.truncated).toBe(true)
  await expect(searchContent({ root, query: "hit", openFiles: "bad" as any })).rejects.toThrow("打开的搜索文件")
})

it("keeps literal option-like queries separate from open-file scope arguments", async () => {
  const root = await fixture()
  const file = join(root, "options.open.txt")
  await writeFile(file, "a--b--")
  const result = await searchContent({ root, query: "--", include: "*.open.txt", openFiles: [file] })
  expect(result.matches.map(match => match.column)).toEqual([2, 5])
  expect(result.truncated).toBe(false)
})

it("cancels streaming open-file searches before starting the disk pass", async () => {
  const root = await fixture()
  const opened = join(root, "many.open.txt")
  await writeFile(opened, "hit\n".repeat(3000))
  const controller = new AbortController()
  await expect(searchContent({ root, query: "hit", openFiles: [opened] }, controller.signal, () => controller.abort())).rejects.toThrow("搜索已取消")
})

it("distinguishes exact limits from truncation, caps a single dense line and validates custom limits", async () => {
  const root = await fixture()
  await writeFile(join(root, "dense.txt"), "前a a a a a a a a a a")
  const options = { root, query: "a", include: "dense.txt" }
  const exact = await searchContent({ ...options, maxResults: 10 })
  expect(exact.matches).toHaveLength(10)
  expect(exact.truncated).toBe(false)
  const subset = await searchContent({ ...options, maxResults: 3 })
  expect(subset.matches.map(match => match.column)).toEqual([2, 4, 6])
  expect(subset.truncated).toBe(true)
  await expect(searchContent({ ...options, maxResults: -1 })).rejects.toThrow("上限")
  await expect(searchContent({ ...options, maxResults: 1.5 })).rejects.toThrow("上限")
})

it("stops progress delivery when an active search is cancelled", async () => {
  const root = await fixture()
  await writeFile(join(root, "cancel.txt"), "match\n".repeat(10000))
  const controller = new AbortController()
  const progress = vi.fn(() => controller.abort())
  await expect(searchContent({ root, query: "match" }, controller.signal, progress)).rejects.toThrow("取消")
  expect(progress).toHaveBeenCalledTimes(1)
})

it("does not truncate a search record larger than four megabytes", async () => {
  const root = await fixture()
  await writeFile(join(root, "large-line.txt"), "x".repeat(5 * 1024 * 1024) + "needle\nneedle")
  const result = await searchContent({ root, query: "needle", include: "large-line.txt" })
  expect(result.matches).toHaveLength(2)
  expect(result.truncated).toBe(false)
})

it("returns every occurrence on a long line with its own preview and real editor column", async () => {
  const root = await fixture()
  const text = "前".repeat(350) + "关键词" + "x".repeat(3000) + "关键词"
  await writeFile(join(root, "long.txt"), text)
  const result = await searchContent({ root, query: "关键词", include: "long.txt" })
  expect(result.matches).toHaveLength(2)
  expect(result.matches.map((match) => match.column)).toEqual([351, 3354])
  for (const match of result.matches) {
    const range = match.ranges[0]
    expect(match.text.slice(range.start, range.end)).toBe("关键词")
    expect(match.text.length).toBeLessThanOrEqual(363)
  }
})

it("combines directory and file scopes, deduplicates overlaps, and retains file filters", async () => {
  const root = await fixture()
  await mkdir(join(root, "src"))
  await writeFile(join(root, "src", "nested.ts"), "needle")
  await writeFile(join(root, "src", "notes.md"), "needle")
  const options = { root, query: "needle", paths: ["src", "src/nested.ts", join(root, "code.ts"), "code.ts"] }
  const result = await searchContent(options)
  expect(result.matches.map((match) => match.relativePath).sort()).toEqual(["code.ts", "code.ts", "src/nested.ts", "src/notes.md"])
  const filtered = await searchContent({ ...options, include: "*.ts", exclude: "code.ts" })
  expect(filtered.matches.map((match) => match.relativePath)).toEqual(["src/nested.ts"])
  expect((await searchContent({ root, query: "needle", paths: ["ignored.txt"] })).matches).toEqual([])
  expect((await searchContent({ root, query: "needle", paths: ["ignored.txt"], includeIgnored: true })).matches).toHaveLength(1)
  await expect(searchContent({ root, query: "needle", paths: ["missing"] })).rejects.toThrow()
  await expect(searchContent({ root, query: "needle", paths: [".."] })).rejects.toThrow("当前项目")
})

it("uses VS Code search-view glob semantics for braces, nested folders and exclude precedence", async () => {
  const root = await fixture()
  await mkdir(join(root, "nested/src"), { recursive: true })
  await writeFile(join(root, "nested/src/view.vue"), "needle")
  await writeFile(join(root, "nested/src/helper.ts"), "needle")
  await writeFile(join(root, "nested/src/notes.md"), "needle")
  expect((await searchContent({ root, query: "needle", include: "*.{ts,vue}", exclude: "code.ts" })).matches.map(hit => hit.relativePath).sort()).toEqual(["nested/src/helper.ts", "nested/src/view.vue"])
  expect((await searchContent({ root, query: "needle", include: "src", exclude: "*.md" })).matches.map(hit => hit.relativePath).sort()).toEqual(["nested/src/helper.ts", "nested/src/view.vue"])
  expect((await searchContent({ root, query: "needle", include: "./src" })).matches).toEqual([])
})

it("disables all excludes when requested, including .git, and supports CRLF anchors and lookarounds", async () => {
  const root = await fixture()
  await writeFile(join(root, ".git", "config"), "needle")
  await writeFile(join(root, "windows.txt"), "needle hit\r\nneedle\r\n")
  expect((await searchContent({ root, query: "needle", include: ".git" })).matches).toEqual([])
  expect((await searchContent({ root, query: "needle", include: ".git", includeIgnored: true })).matches.map(hit => hit.relativePath)).toEqual([".git/config"])
  expect((await searchContent({ root, query: "needle$", regex: true, include: "windows.txt" })).matches.map(hit => hit.line)).toEqual([2])
  expect((await searchContent({ root, query: "needle(?= hit)", regex: true, include: "windows.txt" })).matches.map(hit => hit.line)).toEqual([1])
})

it("honors workspace ignores outside git repositories without inheriting parent ignores, and follows symlinks", async () => {
  const parent = await mkdtemp(join(tmpdir(), "vessel-search-parent-"))
  directories.push(parent)
  const root = join(parent, "project")
  await mkdir(root)
  await writeFile(join(parent, ".ignore"), "parent-ignored.txt\n")
  await writeFile(join(root, ".gitignore"), "local-ignored.txt\nreal/\n")
  await writeFile(join(root, "parent-ignored.txt"), "needle")
  await writeFile(join(root, "local-ignored.txt"), "needle")
  await mkdir(join(root, "real"))
  await writeFile(join(root, "real", "linked.txt"), "needle")
  await symlink(join(root, "real"), join(root, "alias"), "dir")
  expect((await searchContent({ root, query: "needle" })).matches.map(hit => hit.relativePath).sort()).toEqual(["alias/linked.txt", "parent-ignored.txt"])
})

it("matches VS Code's word-endpoint rules instead of ripgrep's punctuation constraints", async () => {
  const root = await fixture()
  await writeFile(join(root, "words.txt"), "x.foo .foo .foobar\n中文 前中文后\n")
  expect((await searchContent({ root, query: ".foo", wholeWord: true, include: "words.txt" })).matches).toHaveLength(2)
  expect((await searchContent({ root, query: "中文", wholeWord: true, include: "words.txt" })).matches).toHaveLength(2)
})

it("keeps root ignore rules in child directory and explicit file scopes without wildcard interpretation", async () => {
  const root = await fixture()
  await writeFile(join(root, ".gitignore"), "node_modules/\nignored.txt\n")
  await mkdir(join(root, "src[1]/node_modules"), { recursive: true })
  await writeFile(join(root, "src[1]/node_modules/dependency.ts"), "needle")
  await writeFile(join(root, "src[1]/ignored.txt"), "needle")
  await writeFile(join(root, "src[1]/source.ts"), "needle")
  const result = await searchContent({ root, query: "needle", paths: ["src[1]"] })
  expect(result.matches.map(hit => hit.relativePath)).toEqual(["src[1]/source.ts"])
  expect((await searchContent({ root, query: "needle", paths: ["src[1]/ignored.txt"] })).matches).toEqual([])
  expect((await searchContent({ root, query: "needle", paths: ["src[1]"], includeIgnored: true })).matches).toHaveLength(3)
})

it("agrees with VS Code-style ripgrep arguments on complete occurrence coordinates above 20000 results", async () => {
  const root = await fixture()
  await mkdir(join(root, "src/node_modules"), { recursive: true })
  await writeFile(join(root, ".gitignore"), "node_modules/\nignored.txt\n")
  for (const name of ["one.ts", "two.vue", ".hidden.md"]) await writeFile(join(root, "src", name), "a A\n".repeat(7500))
  await writeFile(join(root, "src/node_modules/ignored.ts"), "a".repeat(10000))
  const actual = await searchContent({ root, query: "a", paths: ["src"], maxResults: 60000 })
  // Independent reference: run the workspace search with VS Code's default engine flags,
  // then restrict its coordinates to src. This also verifies that pruning preserves ignores.
  const reference = spawnSync(rgPath, ["--json", "--no-config", "--hidden", "--no-require-git", "--no-ignore-parent", "--no-ignore-global", "--follow", "--crlf", "--ignore-case", "--fixed-strings", "--glob", "!**/.git/**", "--", "a", "."], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 10000 })
  expect(reference.status).toBe(0)
  const expected = reference.stdout.trim().split("\n").map(line => JSON.parse(line)).filter(entry => entry.type === "match" && entry.data.path.text.replace(/^\.\//, "").startsWith("src/")).flatMap(({ data }) => data.submatches.map((hit: { start: number }) => `${data.path.text.replace(/^\.\//, "")}:${data.line_number}:${Buffer.from(data.lines.text).subarray(0, hit.start).toString("utf8").length + 1}`)).sort()
  expect(actual.truncated).toBe(false)
  expect(actual.matches).toHaveLength(45000)
  expect(actual.matches.map(hit => `${hit.relativePath}:${hit.line}:${hit.column}`).sort()).toEqual(expected)
})
