import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, beforeAll, expect, it } from "vitest"
import { cloneRepository, listRemoteBranches, parseRemoteBranches, repositoryFolderName, validateRepositoryUrl } from "@main/modules/git/clone"
import { runGit } from "@main/modules/git/git-service"

let root = ""
let source = ""
let sourceUrl = ""
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "vessel-clone-"))
  source = join(root, "origin.git-src")
  mkdirSync(source)
  const git = (...args: string[]) => runGit(["-c", "user.name=t", "-c", "user.email=t@t.t", ...args], source)
  await git("init", "-b", "main")
  writeFileSync(join(source, "a.txt"), "hello")
  await git("add", "."); await git("commit", "-m", "init")
  await git("branch", "feature")
  sourceUrl = pathToFileURL(source).href
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

it("accepts http(s)/ssh/scp-style addresses and rejects option-like or malformed input", () => {
  for (const ok of ["https://github.com/a/b.git", "http://h/x", "ssh://git@h/a/b.git", "git@github.com:a/b.git", "  https://h/x  "]) expect(() => validateRepositoryUrl(ok)).not.toThrow()
  for (const bad of ["", "   ", "--upload-pack=evil", "-oProxyCommand=x", "https://h/a b", "ftp://h/x", "/etc/passwd", "plain-text", "https://h/x\nrm"]) expect(() => validateRepositoryUrl(bad)).toThrow()
})

it("derives a safe folder name from the address", () => {
  expect(repositoryFolderName("https://github.com/a/Project.git")).toBe("Project")
  expect(repositoryFolderName("git@github.com:a/my repo.git")).toBe("my_repo")
  expect(repositoryFolderName("https://h/a/b/")).toBe("b")
  expect(repositoryFolderName("https://h/..")).toBe("repository")
})

it("parses the symbolic HEAD and branch list from ls-remote output", () => {
  const sha = "a".repeat(40)
  expect(parseRemoteBranches(`ref: refs/heads/dev\tHEAD\n${sha}\tHEAD\n${sha}\trefs/heads/dev\n${sha}\trefs/heads/feature/x\n`)).toEqual({ branches: ["dev", "feature/x"], head: "dev" })
  expect(parseRemoteBranches("")).toEqual({ branches: [] })
})

it("lists the branches of a real repository and clones the chosen one", async () => {
  const remote = await listRemoteBranches(sourceUrl)
  expect(remote.branches.sort()).toEqual(["feature", "main"])
  expect(remote.head).toBe("main")
  const parent = join(root, "projects")
  mkdirSync(parent)
  const target = await cloneRepository(sourceUrl, parent, "feature")
  expect(target).toBe(join(parent, "origin.git-src"))
  expect(existsSync(join(target, "a.txt"))).toBe(true)
  expect((await runGit(["rev-parse", "--abbrev-ref", "HEAD"], target)).stdout.trim()).toBe("feature")
})

it("refuses a non-empty target, a missing parent, a bad branch and an unreachable remote", async () => {
  const parent = join(root, "again")
  mkdirSync(parent)
  await cloneRepository(sourceUrl, parent)
  await expect(cloneRepository(sourceUrl, parent)).rejects.toThrow("已存在且不为空")
  await expect(cloneRepository(sourceUrl, join(root, "missing"))).rejects.toThrow("存放文件夹")
  await expect(cloneRepository(sourceUrl, parent, "--evil")).rejects.toThrow("分支名称无效")
  await expect(listRemoteBranches(pathToFileURL(join(root, "nope")).href)).rejects.toThrow()
}, 30000)
