import { access, mkdir, readFile, writeFile, rename } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { DataSource } from "../../../../packages/@vessel/git-graph/upstream/src/dataSource"
import { OriginalDispatcher } from "../../../../packages/@vessel/git-graph/upstream/src/dispatcher"
import { AvatarManager } from "../../../../packages/@vessel/git-graph/upstream/src/avatarManager"
import { RepoFileWatcher } from "../../../../packages/@vessel/git-graph/upstream/src/repoFileWatcher"
import { getConfig } from "../../../../packages/@vessel/git-graph/upstream/src/config"
import { hostContext, spawnGitProcess } from "../../../../packages/@vessel/git-graph/upstream/src/vessel-host"
import { DEFAULT_GIT_GRAPH_VIEW_GLOBAL_STATE, DEFAULT_GIT_GRAPH_VIEW_WORKSPACE_STATE, DEFAULT_REPO_STATE } from "../../../../packages/@vessel/git-graph/upstream/src/defaults"
import { applyExternalConfigFile, generateExternalConfigFile, validateExternalConfigFile } from "../../../../packages/@vessel/git-graph/upstream/src/externalConfig"
import type { GitRepoState, RequestMessage, ResponseMessage, CodeReview } from "../../../../packages/@vessel/git-graph/upstream/src/types"
import { PullRequestProvider } from "../../../../packages/@vessel/git-graph/upstream/src/types"
import type { OriginalGraphBootstrap, OriginalGraphRequest, OriginalGraphResult, OriginalGraphAction } from "../../../shared/original-git-graph"

interface NativeHost {
  copy(text: string): Promise<void>
  openExternal(url: string): Promise<void>
  chooseArchive(root: string, ref: string): Promise<string | null>
}
interface SavedState {
  global: typeof DEFAULT_GIT_GRAPH_VIEW_GLOBAL_STATE
  workspace: typeof DEFAULT_GIT_GRAPH_VIEW_WORKSPACE_STATE
  repos: Record<string, GitRepoState>
  reviews: Record<string, Record<string, CodeReview & { lastActive: number }>>
  settings: Record<string, unknown>
  avatars: Record<string, any>
}
const logger = { log: (_text: string) => {}, logError: (text: string) => console.warn("[Git Graph]", text), logCmd: (_command: string, _args: string[]) => {} }
const subscribe = () => ({ dispose() { /* No VS Code configuration emitter is needed. */ } })

/** Original dispatcher + Git backend, replacing only VS Code's host services. */
export class OriginalGraphService {
  private state: SavedState = { global: { ...DEFAULT_GIT_GRAPH_VIEW_GLOBAL_STATE }, workspace: { ...DEFAULT_GIT_GRAPH_VIEW_WORKSPACE_STATE }, repos: {}, reviews: {}, settings: {}, avatars: {} }
  private loaded?: Promise<void>
  private saving = Promise.resolve()
  private version?: Promise<string>
  private avatars?: AvatarManager
  private avatarPromise?: Promise<AvatarManager>
  private watchers = new Map<string, Set<RepoFileWatcher>>()
  constructor(private readonly stateFile: string) {}
  watch(value: string, notify: () => void) {
    const root = this.root(value), watcher = new RepoFileWatcher(logger, notify)
    const entries = this.watchers.get(root) ?? new Set<RepoFileWatcher>()
    entries.add(watcher); this.watchers.set(root, entries); watcher.start(root)
    return () => { watcher.stop(); entries.delete(watcher); if (!entries.size) this.watchers.delete(root) }
  }
  private load() {
    return this.loaded ??= readFile(this.stateFile, "utf8").then(text => { const saved = JSON.parse(text); this.state = { ...this.state, ...saved } }).catch(error => { if (error.code !== "ENOENT") console.warn("[Git Graph] Unable to load saved state", error.message) })
  }
  private save = () => {
    const text = JSON.stringify(this.state)
    const task = this.saving.then(async () => { await mkdir(dirname(this.stateFile), { recursive: true }); await writeFile(`${this.stateFile}.tmp`, text); await rename(`${this.stateFile}.tmp`, this.stateFile) })
    this.saving = task.catch(() => {})
    return task.then(() => null, error => error instanceof Error ? error.message : String(error))
  }
  private root(value: string) { if (typeof value !== "string" || !isAbsolute(value) || value.includes("\0")) throw new Error("无效的 Git 仓库路径"); return resolve(value) }
  private file(root: string, file: string) {
    if (typeof file !== "string" || file.includes("\0")) throw new Error("无效的文件路径")
    const target = resolve(root, file), path = relative(root, target)
    if (path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error("文件必须位于当前仓库内")
    return target
  }
  private async repo(root: string) {
    let state = this.state.repos[root]
    if (!state) {
      state = structuredClone(DEFAULT_REPO_STATE)
      try { const file = JSON.parse(await readFile(join(root, ".vscode/vscode-git-graph.json"), "utf8")); if (validateExternalConfigFile(file) === null) applyExternalConfigFile(file, state) } catch { /* An external repo config is optional. */ }
      this.state.repos[root] = state
    }
    return state
  }
  private async source() {
    this.version ??= spawnGitProcess(["--version"], process.cwd()).then(([, output]) => output.toString().match(/\d+\.\d+\.\d+/)?.[0] ?? "2.0.0")
    return new DataSource({ path: "git", version: await this.version }, subscribe, subscribe, logger)
  }
  async bootstrap(value: string): Promise<OriginalGraphBootstrap> {
    const root = this.root(value); await this.load(); await this.repo(root)
    return hostContext.run({ settings: this.state.settings, actions: [], effects: {} }, async () => {
      const source = await this.source()
      if (!(await source.repoRoot(root))) throw new Error("当前项目不是 Git 仓库")
      const config = getConfig()
      const mapping = { commitDetailsView: "commitDetailsView", commitOrdering: "commitOrder", contextMenuActionsVisibility: "contextMenuActionsVisibility", customBranchGlobPatterns: "customBranchGlobPatterns", customEmojiShortcodeMappings: "customEmojiShortcodeMappings", customPullRequestProviders: "customPullRequestProviders", dateFormat: "dateFormat", defaultColumnVisibility: "defaultColumnVisibility", dialogDefaults: "dialogDefaults", enhancedAccessibility: "enhancedAccessibility", fetchAndPrune: "fetchAndPrune", fetchAndPruneTags: "fetchAndPruneTags", fetchAvatars: "fetchAvatars", graph: "graph", includeCommitsMentionedByReflogs: "includeCommitsMentionedByReflogs", initialLoadCommits: "initialLoadCommits", keybindings: "keybindings", loadMoreCommits: "loadMoreCommits", loadMoreCommitsAutomatically: "loadMoreCommitsAutomatically", markdown: "markdown", mute: "muteCommits", onlyFollowFirstParent: "onlyFollowFirstParent", onRepoLoad: "onRepoLoad", referenceLabels: "referenceLabels", repoDropdownOrder: "repoDropdownOrder", showRemoteBranches: "showRemoteBranches", showStashes: "showStashes", showTags: "showTags" }
      return { initialState: { config: Object.fromEntries(Object.entries(mapping).map(([key, getter]) => [key, config[getter]])), lastActiveRepo: root, loadViewTo: { repo: root }, repos: { [root]: this.state.repos[root] }, loadRepoInfoRefreshId: 0, loadCommitsRefreshId: 0 }, globalState: this.state.global, workspaceState: this.state.workspace, settings: this.state.settings } as OriginalGraphBootstrap
    })
  }
  private review(root: string, id: string) {
    const review = this.state.reviews[root]?.[id]
    if (!review || review.lastActive < Date.now() - 90 * 86400000) return null
    review.lastActive = Date.now(); void this.save()
    return review
  }
  private async avatarManager(source: DataSource) {
    return this.avatarPromise ??= (async () => {
      const storage = join(dirname(this.stateFile), "git-graph-avatars"); await mkdir(storage, { recursive: true })
      const manager = this.avatars = new AvatarManager(source, {
        getAvatarStoragePath: () => storage, getAvatarCache: () => this.state.avatars,
        saveAvatar: (email: string, avatar: any) => { this.state.avatars[email] = avatar; return this.save() },
        removeAvatarFromCache: (email: string) => { delete this.state.avatars[email]; return this.save() },
        clearAvatarCache: () => { this.state.avatars = {}; return this.save() }
      }, logger)
      return manager
    })()
  }
  async request(value: string, message: OriginalGraphRequest, native: NativeHost): Promise<OriginalGraphResult> {
    const root = this.root(value); await this.load(); await this.repo(root)
    if (!message || typeof message.command !== "string") throw new Error("无效的 Git Graph 消息")
    if ("repo" in message && this.root(message.repo) !== root) throw new Error("Git Graph 只能操作绑定的仓库")
    if (message.command === "saveExtensionSettings") {
      if (!message.settings || typeof message.settings !== "object" || Array.isArray(message.settings)) throw new Error("无效的 Git Graph 设置")
      this.state.settings = message.settings
      const error = await this.save(); if (error) throw new Error(error)
      return { messages: [], actions: [{ kind: "reload" }] }
    }
    const messages: ResponseMessage[] = [], actions: OriginalGraphAction[] = []
    return hostContext.run({ settings: this.state.settings, actions, effects: {} }, async () => {
      const source = await this.source()
      const sendMessage = (response: ResponseMessage) => messages.push(response)
      const success = async (action: () => unknown) => { await action(); return null }
      const openExternalUrl = async (url: string) => {
        if (!/^(https?:|mailto:)/i.test(url)) throw new Error("不支持的外部链接")
        return success(() => native.openExternal(url))
      }
      const fileAtRevision = async (_repo: string, hash: string, file: string) => { this.file(root, file); actions.push({ kind: "file", path: file, hash, content: await source.getCommitFile(root, hash, file) }); return null }
      const workingFile = async (file: string, hash?: string | null) => {
        const exists = (path: string) => access(this.file(root, path)).then(() => true, () => false)
        if (await exists(file)) return file
        const renamed = hash && hash !== "*" ? await source.getNewPathOfRenamedFile(root, hash, file) : null
        return renamed && await exists(renamed) ? renamed : null
      }
      const viewDiff = async (_repo: string, from: string, to: string, oldPath: string, newPath: string, type: string) => {
        this.file(root, oldPath); this.file(root, newPath)
        const before = from === to ? to === "*" ? "HEAD" : `${from}^` : from
        const args = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--find-renames", ...(from === to && to !== "*" ? ["--root"] : [])]
        let output: Buffer
        if (from === to && to !== "*") {
          const [result, diff, error] = await spawnGitProcess(["show", "--format=", "--diff-merges=first-parent", "--no-ext-diff", "--no-textconv", "--no-color", "--root", to, "--", `:(literal)${newPath}`, `:(literal)${oldPath}`], root)
          if (result.code !== 0) throw new Error(error); output = diff
        } else {
          const [result, diff, error] = await spawnGitProcess([...args, before, ...(to === "*" ? [] : [to]), "--", `:(literal)${oldPath}`, `:(literal)${newPath}`], root)
          if (result.code !== 0) throw new Error(error); output = diff
        }
        if (type === "U" && to === "*") {
          const content = await readFile(this.file(root, newPath), "utf8")
          output = Buffer.from(`--- /dev/null\n+++ b/${newPath}\n@@ -0,0 +1,${content.split("\n").length} @@\n${content.split("\n").map(line => `+${line}`).join("\n")}`)
        }
        actions.push({ kind: "diff", path: newPath, from, to, diff: output.toString() }); return null
      }
      hostContext.getStore()!.effects = {
        copyToClipboard: (text: string) => success(() => native.copy(text)),
        copyFilePathToClipboard: (_repo: string, file: string, absolute: boolean) => success(() => native.copy(absolute ? this.file(root, file) : file)),
        openExternalUrl,
        openFile: async (_repo: string, file: string, hash?: string | null) => {
          const current = await workingFile(file, hash); if (!current) throw new Error("工作区中找不到该文件")
          actions.push({ kind: "openFile", path: this.file(root, current) }); return null
        },
        viewFileAtRevision: fileAtRevision, viewDiff,
        viewDiffWithWorkingFile: async (_repo: string, hash: string, file: string) => {
          const current = await workingFile(file, hash)
          return viewDiff(root, hash, "*", file, current ?? file, current ? current === file ? "M" : "R" : "D")
        },
        viewScm: () => { actions.push({ kind: "scm" }); return null },
        openExtensionSettings: () => { actions.push({ kind: "settings", settings: this.state.settings }); return null },
        showErrorMessage: (text: string) => actions.push({ kind: "error", message: text }),
        archive: async (_repo: string, ref: string) => { const path = await native.chooseArchive(root, ref); return path ? source.archive(root, ref, path, path.endsWith(".tar") ? "tar" : "zip") : null },
        createPullRequest: async (config: any, owner: string, repo: string, branch: string) => {
          const templates: Record<number, string> = { [PullRequestProvider.GitHub]: "$1/$5/$6/compare/$8...$2:$4", [PullRequestProvider.GitLab]: "$1/$2/$3/-/merge_requests/new?merge_request[source_branch]=$4&merge_request[target_branch]=$8&merge_request[target_project_id]=$7", [PullRequestProvider.Bitbucket]: "$1/$2/$3/pull-requests/new?source=$2/$3::$4&dest=$5/$6::$8" }
          const template = config.custom?.templateUrl ?? templates[config.provider]
          if (!template) throw new Error("无效的 Pull Request 提供者")
          const values = [config.hostRootUrl, owner, repo, branch, config.destOwner, config.destRepo, config.destProjectId, config.destBranch]
          return openExternalUrl(template.replace(/\$([1-8])/g, (_: string, index: string) => values[Number(index) - 1]))
        }
      }
      const extensionState = {
        setLastActiveRepo: () => {}, getCodeReview: (_repo: string, id: string) => this.review(root, id),
        setGlobalViewState: (state: any) => { this.state.global = { ...this.state.global, ...state }; return this.save() },
        setWorkspaceViewState: (state: any) => { this.state.workspace = { ...this.state.workspace, ...state }; return this.save() },
        startCodeReview: async (_repo: string, id: string, files: string[], lastViewedFile: string | null) => {
          const codeReview = { id, lastActive: Date.now(), lastViewedFile, remainingFiles: files }
          ;(this.state.reviews[root] ??= {})[id] = codeReview; const error = await this.save(); return { codeReview, error }
        },
        endCodeReview: (_repo: string, id: string) => { delete this.state.reviews[root]?.[id]; return this.save() },
        updateCodeReview: (_repo: string, id: string, remainingFiles: string[], lastViewedFile: string | null) => {
          const review = this.review(root, id); if (!review) return Promise.resolve("找不到代码评审记录")
          if (!remainingFiles.length) delete this.state.reviews[root][id]
          else Object.assign(review, { remainingFiles, lastActive: Date.now(), ...(lastViewedFile === null ? {} : { lastViewedFile }) })
          return this.save()
        }
      }
      const respondLoadRepos = () => sendMessage({ command: "loadRepos", repos: { [root]: this.state.repos[root] }, lastActiveRepo: root, loadViewTo: null } as any)
      const dispatcher = new OriginalDispatcher({ dataSource: source, extensionState, sendMessage, currentRepo: root, respondLoadRepos,
        repoFileWatcher: {
          mute: () => this.watchers.get(root)?.forEach(watcher => watcher.mute()),
          unmute: () => this.watchers.get(root)?.forEach(watcher => watcher.unmute()),
          start: () => { /* Bound root watchers are owned by the mounted view. */ }
        },
        repoManager: { getRepos: () => ({ [root]: this.state.repos[root] }), checkReposExist: async () => false, searchWorkspaceForRepos: async () => { respondLoadRepos(); return true },
          setRepoState: (_repo: string, state: GitRepoState) => { this.state.repos[root] = { ...this.state.repos[root], ...state }; return this.save() },
          exportRepoConfig: async () => { const dir = join(root, ".vscode"); await mkdir(dir, { recursive: true }); await writeFile(join(dir, "vscode-git-graph.json"), JSON.stringify(generateExternalConfigFile(this.state.repos[root]), null, 4)); return null }
        },
        avatarManager: {
          getAvatarImage: async (email: string) => (await this.avatarManager(source)).getAvatarImage(email),
          fetchAvatarImage: async (email: string, repo: string, remote: string | null, commits: string[]) => {
            const manager = await this.avatarManager(source)
            await new Promise<void>(resolve => {
              const done = () => { clearTimeout(timer); subscription.dispose(); resolve() }
              const subscription = manager.onAvatar((avatar: { email: string; image: string }) => { if (avatar.email === email) { sendMessage({ command: "fetchAvatar", ...avatar }); done() } })
              const timer = setTimeout(done, 20_000); manager.fetchAvatarImage(email, repo, remote, commits)
            })
          }
        }
      })
      try { await dispatcher.dispatch(message as RequestMessage); await this.saving }
      catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        messages.push({ ...message, error: reason, errors: [reason], commitDetails: null, fileChanges: [], config: null } as any)
      }
      return { messages, actions }
    })
  }
  dispose() { this.avatars?.dispose(); this.watchers.forEach(entries => entries.forEach(watcher => watcher.stop())); this.watchers.clear() }
}
