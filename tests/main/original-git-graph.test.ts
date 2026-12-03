import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it, vi } from "vitest"
import { OriginalGraphService } from "@main/modules/git/original-graph"
import { CommitOrdering, GitConfigLocation, TagType } from "../../packages/@vessel/git-graph/upstream/src/types"

const roots: string[] = [], services: OriginalGraphService[] = []
afterEach(async () => { services.forEach(service => service.dispose()); services.length = 0; await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
const native = () => ({ copy: vi.fn(async () => {}), openExternal: vi.fn(async () => {}), chooseArchive: vi.fn(async () => null as string | null) })
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "vessel-original-graph-")); roots.push(dir)
  const root = join(dir, "repo")
  execFileSync("git", ["init", "--quiet", "-b", "main", root])
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  git("config", "user.name", "Graph Test"); git("config", "user.email", "graph@test"); git("config", "commit.gpgSign", "false"); git("config", "tag.gpgSign", "false")
  await writeFile(join(root, "file.txt"), "base\n"); git("add", "."); git("commit", "--quiet", "-m", "root | 提交")
  const first = git("rev-parse", "HEAD")
  await writeFile(join(root, "file.txt"), "base\nsecond\n"); git("commit", "--quiet", "-am", "second")
  const head = git("rev-parse", "HEAD")
  const stateFile = join(dir, "state.json"), service = new OriginalGraphService(stateFile); services.push(service)
  return { dir, root, git, first, head, stateFile, service, host: native() }
}

it("uses the original repo info, commit/ref/stash model, details and comparison protocol", async () => {
  const { root, git, first, head, service, host } = await fixture()
  git("branch", "feature/ui"); git("remote", "add", "origin", root); git("update-ref", "refs/remotes/origin/main", head)
  git("tag", "v1", first); git("tag", "-a", "v2", "-m", "annotated")
  await writeFile(join(root, "file.txt"), "stashed\n"); git("stash", "push", "-m", "review me")
  await writeFile(join(root, "file.txt"), "working\n")
  const bootstrap = await service.bootstrap(root)
  expect(bootstrap.initialState.config.graph.grid).toMatchObject({ x: 16, y: 24 })
  expect(bootstrap.initialState.config.graph.colours[0]).toBe("#0085d9")
  const info: any = (await service.request(root, { command: "loadRepoInfo", repo: root, refreshId: 3, showRemoteBranches: true, showStashes: true, hideRemotes: [] }, host)).messages[0]
  expect(info).toMatchObject({ command: "loadRepoInfo", refreshId: 3, isRepo: true, head: "main", remotes: ["origin"], error: null })
  expect(info.branches).toContain("feature/ui"); expect(info.stashes).toHaveLength(1)
  const history: any = (await service.request(root, { command: "loadCommits", repo: root, refreshId: 4, branches: null, maxCommits: 200, showTags: true, showRemoteBranches: true, includeCommitsMentionedByReflogs: false, onlyFollowFirstParent: false, commitOrdering: CommitOrdering.Date, remotes: info.remotes, hideRemotes: [], stashes: info.stashes }, host)).messages[0]
  expect(history.error).toBeNull(); expect(history.refreshId).toBe(4)
  expect(history.commits[0].hash).toBe("*")
  expect(history.commits.find((commit: any) => commit.hash === head)).toMatchObject({ heads: ["feature/ui", "main"], remotes: [{ name: "origin/main", remote: "origin" }], tags: [{ name: "v2", annotated: true }] })
  expect(history.commits.some((commit: any) => commit.stash !== null)).toBe(true)
  const detail: any = (await service.request(root, { command: "commitDetails", repo: root, commitHash: head, hasParents: true, stash: null, avatarEmail: null, refresh: false }, host)).messages[0]
  expect(detail.commitDetails).toMatchObject({ hash: head, body: "second", fileChanges: [{ newFilePath: "file.txt", additions: 1, deletions: 0 }] })
  const comparison: any = (await service.request(root, { command: "compareCommits", repo: root, commitHash: head, compareWithHash: first, fromHash: first, toHash: head, refresh: false }, host)).messages[0]
  expect(comparison).toMatchObject({ error: null, fileChanges: [{ newFilePath: "file.txt", additions: 1, deletions: 0 }] })
})

it("executes original branch/tag dialogs' commands and retains view settings and code reviews", async () => {
  const { root, git, head, service, stateFile, host } = await fixture()
  await service.bootstrap(root)
  expect((await service.request(root, { command: "createBranch", repo: root, branchName: "test-branch", commitHash: head, checkout: false, force: false }, host)).messages[0]).toMatchObject({ errors: [null] })
  await service.request(root, { command: "renameBranch", repo: root, oldName: "test-branch", newName: "renamed" }, host)
  expect(git("branch", "--list", "renamed")).toContain("renamed")
  expect((await service.request(root, { command: "addTag", repo: root, tagName: "review", commitHash: head, type: TagType.Annotated, message: "review tag", force: false, pushToRemote: null, pushSkipRemoteCheck: false }, host)).messages[0]).toMatchObject({ errors: [null] })
  const tag: any = (await service.request(root, { command: "tagDetails", repo: root, tagName: "review", commitHash: head }, host)).messages[0]
  expect(tag.error).toBeNull(); expect(tag.details.message).toContain("review tag")
  const state = (await service.bootstrap(root)).initialState.repos[root]
  await service.request(root, { command: "setRepoState", repo: root, state: { ...state, hideRemotes: ["origin"], cdvHeight: 320 } }, host)
  await service.request(root, { command: "setWorkspaceViewState", state: { findIsRegex: true, findIsCaseSensitive: true, findOpenCommitDetailsView: true } }, host)
  await service.request(root, { command: "startCodeReview", repo: root, id: head, files: ["file.txt", "other.txt"], lastViewedFile: "file.txt", commitHash: head, compareWithHash: null }, host)
  await service.request(root, { command: "updateCodeReview", repo: root, id: head, remainingFiles: ["other.txt"], lastViewedFile: "other.txt" }, host)
  const restarted = new OriginalGraphService(stateFile); services.push(restarted)
  const restored = await restarted.bootstrap(root)
  expect(restored.initialState.repos[root]).toMatchObject({ hideRemotes: ["origin"], cdvHeight: 320 })
  expect(restored.workspaceState.findIsRegex).toBe(true)
  const detail: any = (await restarted.request(root, { command: "commitDetails", repo: root, commitHash: head, hasParents: true, stash: null, avatarEmail: null, refresh: false }, host)).messages[0]
  expect(detail.codeReview).toMatchObject({ id: head, remainingFiles: ["other.txt"], lastViewedFile: "other.txt" })
  await restarted.request(root, { command: "exportRepoConfig", repo: root }, host)
  expect(JSON.parse(await readFile(join(root, ".vscode/vscode-git-graph.json"), "utf8"))).toMatchObject({ hideRemotes: ["origin"] })
  const globalConfig = await restarted.request(root, { command: "editUserDetails", repo: root, name: "Local User", email: "local@test", location: GitConfigLocation.Local, deleteLocalEmail: false, deleteLocalName: false }, host)
  expect(globalConfig.messages[0]).toMatchObject({ errors: [null, null] })
  expect(git("config", "--local", "user.name")).toBe("Local User")
})

it("adapts file/diff/clipboard/terminal/settings actions and refuses a different repository", async () => {
  const { root, first, head, service, host } = await fixture()
  const file = await service.request(root, { command: "viewFileAtRevision", repo: root, hash: first, filePath: "file.txt" }, host)
  expect(file.actions).toEqual([{ kind: "file", path: "file.txt", hash: first, content: "base\n" }])
  const diff = await service.request(root, { command: "viewDiff", repo: root, fromHash: head, toHash: head, oldFilePath: "file.txt", newFilePath: "file.txt", type: "M" as any }, host)
  expect(diff.actions[0]).toMatchObject({ kind: "diff", path: "file.txt" }); expect(diff.actions[0].diff).toContain("+second")
  await service.request(root, { command: "copyToClipboard", type: "Commit Hash", data: head }, host)
  expect(host.copy).toHaveBeenCalledWith(head)
  expect((await service.request(root, { command: "openTerminal", repo: root, name: "Terminal" }, host)).actions[0]).toMatchObject({ kind: "terminal", cwd: root })
  expect((await service.request(root, { command: "openExtensionSettings" }, host)).actions[0]).toMatchObject({ kind: "settings" })
  await expect(service.request(root, { command: "loadConfig", repo: "/another-repo", remotes: [] }, host)).rejects.toThrow("绑定的仓库")
  const invalid: any = await service.request(root, { command: "viewFileAtRevision", repo: root, hash: head, filePath: "../private.txt" }, host)
  expect(invalid.messages[0].error).toContain("当前仓库内")
})

it("finds renamed working files and persists extension settings", async () => {
  const { root, git, head, service, stateFile, host } = await fixture()
  git("mv", "file.txt", "renamed.txt"); git("commit", "--quiet", "-m", "rename file")
  await writeFile(join(root, "renamed.txt"), "base\nsecond\nthird\n")
  const opened = await service.request(root, { command: "openFile", repo: root, hash: head, filePath: "file.txt" }, host)
  expect(opened.actions).toEqual([{ kind: "openFile", path: join(root, "renamed.txt") }])
  const diff = await service.request(root, { command: "viewDiffWithWorkingFile", repo: root, hash: head, filePath: "file.txt" }, host)
  expect(diff.actions[0]).toMatchObject({ kind: "diff", path: "renamed.txt" })
  expect(diff.actions[0].diff).toContain("+third")
  await service.request(root, { command: "saveExtensionSettings", settings: { "graph.style": "angular", "repository.commits.order": "topological" } }, host)
  const restarted = new OriginalGraphService(stateFile); services.push(restarted)
  expect((await restarted.bootstrap(root)).initialState.config.graph.style).toBe(1)
})

it("refreshes on external working-tree changes and stops its native watcher", async () => {
  const { root, service } = await fixture()
  const changed = vi.fn(), stop = service.watch(root, changed)
  await writeFile(join(root, "external.txt"), "external change")
  await vi.waitFor(() => expect(changed).toHaveBeenCalled(), { timeout: 2500 })
  stop(); changed.mockClear()
  await writeFile(join(root, "external.txt"), "after close")
  await new Promise(resolve => setTimeout(resolve, 850))
  expect(changed).not.toHaveBeenCalled()
})
