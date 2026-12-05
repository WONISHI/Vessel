import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import { useGitSelectionState } from "./use-git-selection-state"
import { useGitAutoFetch } from "./use-git-auto-fetch"
import { captureGitFileOrder, reconcileGitFileSelection } from "../file-selection-state"
import { getCommitDraft, syncMergeCommitDraft } from "@/pages/git/commit-drafts"
import { type GitRemoteOperation } from "@/pages/git/components/operation-loading"
import { toast } from "@/components/ui/sonner"
import type { GitCommitDetail, GitCommitItem, GitStatusResult, GitStashEntry } from "@vessel/type"
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { cacheGitRepoPath, cleanGitErrorMessage, findCommitIndexForBranch, getInitialRepoPath, persistGitRepoPath, getSavedGitRepositories, GIT_CURRENT_REPO_KEY, GIT_REPOSITORIES_KEY, parseGitRepositories, type GitRepository } from "@/pages/git/utils"
import { transitionPage } from "@/lib/page-transition"
import { useGitViewState } from "../view-state"

function addRepository(projects: GitRepository[], path: string) {
  return !path || projects.some(item => item.path === path) ? projects : [...projects, { path, name: path.split(/[\\/]/).filter(Boolean).pop() || path }]
}

/** 仓库数据状态、刷新逻辑与派生计数 */
export function useGitRepository() {
  const visible = useContext(WorkspaceVisible)
  const [repositorySettingsOpen, setRepositorySettingsOpen] = useState(false)
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [repoPath, updateRepoPath] = useState<string>(getInitialRepoPath)
  const lastGitSignature = useRef("")
  const [libraryProjects, setLibraryProjects] = useState<GitRepository[]>(getSavedGitRepositories)
  const [repositoriesLoaded, setRepositoriesLoaded] = useState(false)
  const [deviceRepositoriesLoaded, setDeviceRepositoriesLoaded] = useState<boolean | null>(() => window.electronAPI.localState ? null : false)
  const selectedExplicitly = useRef(false)
  const setRepoPath = useCallback((path: string) => {
    selectedExplicitly.current = true
    persistGitRepoPath(path)
    updateRepoPath(path)
    if (path) setLibraryProjects(current => addRepository(current, path))
  }, [])
  useEffect(() => {
    const select = (event: Event) => setRepoPath((event as CustomEvent<string>).detail)
    window.addEventListener("vessel:git-repository-selected", select)
    return () => window.removeEventListener("vessel:git-repository-selected", select)
  }, [setRepoPath])

  useEffect(() => {
    const store = window.electronAPI.localState
    if (!store) return
    let active = true
    const previous = getInitialRepoPath()
    void Promise.all([store.get<unknown>(GIT_REPOSITORIES_KEY), store.get<unknown>(GIT_CURRENT_REPO_KEY)]).then(([saved, currentPath]) => {
      if (!active) return
      const restoring = !selectedExplicitly.current
      const selected = restoring ? (typeof currentPath === "string" ? currentPath : previous) : ""
      setLibraryProjects(current => addRepository([...new Map([...parseGitRepositories(saved), ...current].map(item => [item.path, item])).values()], selected))
      if (restoring) {
        updateRepoPath(selected)
        if (selected && currentPath == null) persistGitRepoPath(selected)
        else cacheGitRepoPath(selected)
      }
      setDeviceRepositoriesLoaded(true)
    }).catch(error => {
      if (!active) return
      console.error("读取本机 Git 仓库记录失败", error)
      setDeviceRepositoriesLoaded(false)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    void window.electronAPI.getAppState<GitRepository[]>(GIT_REPOSITORIES_KEY).then(saved => {
      if (!active) return
      const valid = parseGitRepositories(saved)
      setLibraryProjects(current => [...new Map([...valid, ...current].map(item => [item.path, item])).values()])
      setRepositoriesLoaded(true)
    }).catch(error => { if (active) toast.error("读取 Git 仓库记录失败", { description: String(error) }) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    try { localStorage.setItem(GIT_REPOSITORIES_KEY, JSON.stringify(libraryProjects)) } catch { /* Database persistence remains available. */ }
    if (deviceRepositoriesLoaded) void window.electronAPI.localState.set(GIT_REPOSITORIES_KEY, libraryProjects)
      .catch(error => console.error("保存本机 Git 仓库列表失败", error))
    if (deviceRepositoriesLoaded !== null && repositoriesLoaded) void window.electronAPI.setAppState(GIT_REPOSITORIES_KEY, libraryProjects)
      .catch(error => toast.error("保存 Git 仓库记录失败", { description: String(error) }))
  }, [libraryProjects, repositoriesLoaded, deviceRepositoriesLoaded])

  const [isRepo, setIsRepo] = useState<boolean | null>(null)
  const [activeTab, setActiveTab] = useGitViewState(repoPath, "activeTab")
  const [loading, setLoading] = useState(false)
  const [remoteOperation, setRemoteOperation] = useState<GitRemoteOperation | null>(null)
  const remotePending = useRef(false)
  const [status, setStatus] = useState<GitStatusResult | null>(null)
  const [branches, setBranches] = useState<{ local: string[]; remote: string[]; current: string }>({
    local: [],
    remote: [],
    current: ""
  })
  const [commits, setCommits] = useState<GitCommitItem[]>([])
  const [unpushedHashes, setUnpushedHashes] = useState<Set<string>>(new Set())
  const [commitTotal, setCommitTotal] = useState(0)
  // Badges count only the current branch, independent of the history list scope.
  const [branchCommitTotal, setBranchCommitTotal] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const historyVersion = useRef(0)
  const historyPending = useRef<number | null>(null)
  useLayoutEffect(() => { if (!visible) historyVersion.current++ }, [visible])
  const [historyFailed, setHistoryFailed] = useState(false)
  const [selectedCommitIndex, setSelectedCommitIndex] = useGitViewState(repoPath, "selectedCommitIndex")
  /** Nonzero bump asks the history list to scroll the selected tip into view. */
  const [historyFocusNonce, setHistoryFocusNonce] = useState(0)
  /** Branch leaf click waits for history (and optional scope refresh) before selecting tip. */
  const pendingBranchTipRef = useRef<string | null>(null)
  const branchTipLoadAttemptsRef = useRef(0)
  const [branchTipRequestId, setBranchTipRequestId] = useState(0)
  const [commitDetail, setCommitDetail] = useState<GitCommitDetail | null>(null)
  const [historyScope, setHistoryScope] = useGitViewState(repoPath, "historyScope")

  // Repository-scoped selection survives route unmounts and stays isolated when switching repositories.
  const selection = useGitSelectionState(repoPath)
  const { selectedFile, activeFileSection } = selection
  const statusRepoPath = useRef(repoPath)
  const [diffText, setDiffText] = useState("")

  const [stashes, setStashes] = useState<GitStashEntry[]>([])

  // Commit 表单
  const commitMessage = useMemo(() => getCommitDraft(repoPath), [repoPath])
  const [commitMessageReset, setCommitMessageReset] = useState(0)
  useEffect(() => {
    if (!repoPath) return
    let cancelled = false
    window.electronAPI.git.getRepositorySettings(repoPath).then((settings) => {
      if (!cancelled && !commitMessage.current && settings.templateMode !== "none" && settings.template) {
        commitMessage.current = settings.template
        setCommitMessageReset((value) => value + 1)
      }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [repoPath, repositorySettingsOpen])
  const [isAmend, setIsAmend] = useState(false)

  // 弹窗状态
  const [createBranchOpen, setCreateBranchOpen] = useState(false)
  const [branchStartPoint, setBranchStartPoint] = useState<string | undefined>(undefined)
  const [branchNamePrefix, setBranchNamePrefix] = useState("")
  const [mergeBranchOpen, setMergeBranchOpen] = useState(false)

  // 刷新当前仓库数据

  /** Refreshes refresh. */
  const refresh = useCallback(async (silent = false) => {
    if (!visible) return
    if (!repoPath) {
      setIsRepo(false)
      return
    }
    const version = ++historyVersion.current
    historyPending.current = null
    setHistoryFailed(false)
    setHistoryLoading(false)
    if (!silent) setLoading(true)
    try {
      const git = window.electronAPI.git
      const valid = await git.isRepo(repoPath)
      if (version !== historyVersion.current) return
      if (!valid) {
        const showEmpty = () => {
          if (version !== historyVersion.current) return
          statusRepoPath.current = repoPath
          setIsRepo(false)
          setLoading(false)
        }
        if (statusRepoPath.current !== repoPath) await transitionPage(showEmpty, "git", { contentReady: true })
        else showEmpty()
        return
      }

      const isAll = historyScope === "all"
      const [statusRes, branchRes, logRes, stashRes, totalRes, unpushedRes, branchTotalRes] = await Promise.all([
        git.getStatus(repoPath),
        git.getBranches(repoPath),
        git.getLog(repoPath, 150, 0, isAll),
        git.getStashes(repoPath).catch(() => []),
        git.getLogCount(repoPath, isAll),
        git.getUnpushedCommits(repoPath).catch(() => []),
        // 当前分支范围下与 totalRes 相同，避免重复计数
        isAll ? git.getLogCount(repoPath, false).catch(() => 0) : null
      ])

      if (version !== historyVersion.current) return
      const applyRepository = () => {
        if (version !== historyVersion.current) return
        const fileOrder = captureGitFileOrder(repoPath)
        setIsRepo(true)
        setCommitTotal(totalRes)
        setBranchCommitTotal(branchTotalRes ?? totalRes)
        statusRepoPath.current = repoPath
        setStatus(statusRes)
        if (syncMergeCommitDraft(commitMessage, statusRes.mergeMessage)) setCommitMessageReset(value => value + 1)
        // Notify the resource-library tree only when the change set really differs, never on every reload.
        const signature = JSON.stringify([statusRes.staged, statusRes.unstaged, statusRes.untracked, statusRes.conflicts].map((list) => list.map((file) => `${file.path}:${file.status}`)))
        if (signature !== lastGitSignature.current) {
          lastGitSignature.current = signature
          window.dispatchEvent(new Event("vessel:git-changed"))
        }
        setBranches(branchRes)
        setCommits(logRes)
        setStashes(stashRes || [])
        setUnpushedHashes(new Set(unpushedRes || []))

        reconcileGitFileSelection(repoPath, statusRes, fileOrder)
        setLoading(false)
      }
      // Capture the outgoing repository only once the destination data is ready.
      // Ordinary refreshes and history-scope changes stay still.
      if (statusRepoPath.current !== repoPath) await transitionPage(applyRepository, "git", { contentReady: true })
      else applyRepository()
    } catch (err: any) {
      if (version !== historyVersion.current) return
      toast.error("读取仓库信息失败", { description: cleanGitErrorMessage(err) })
    } finally {
      if (version === historyVersion.current) setLoading(false)
    }
  }, [repoPath, historyScope, commitMessage, visible])

  /** Loads the next history page while rejecting responses from an older refresh. */
  const loadMoreHistory = async () => {
    if (!visible || historyPending.current !== null || historyLoading || loading || commits.length >= commitTotal) return
    const version = historyVersion.current
    historyPending.current = version
    setHistoryFailed(false)
    setHistoryLoading(true)
    try {
      const isAll = historyScope === "all"
      const next = await window.electronAPI.git.getLog(repoPath, 150, commits.length, isAll)
      if (version !== historyVersion.current) return
      setCommits((current) => [...new Map([...current, ...next].map((commit) => [commit.hash, commit])).values()])
      if (!next.length) setCommitTotal(commits.length)
    } catch (error) {
      if (version === historyVersion.current) {
        setHistoryFailed(true)
        toast.error("加载历史记录失败", { description: cleanGitErrorMessage(error) })
      }
    } finally {
      if (version === historyVersion.current) { historyPending.current = null; setHistoryLoading(false) }
    }
  }

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) void refresh() })
    return () => { cancelled = true }
  }, [refresh])

  // 合并连续文件事件，避免保存文件时重复扫描仓库。
  useEffect(() => {
    if (!repoPath || !visible) return
    let disposed = false
    let watchId: string | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let running = false
    let pending = false
    const reload = async () => {
      if (disposed) return
      if (running) {
        pending = true
        return
      }
      running = true
      await refresh(true)
      running = false
      if (pending && !disposed) {
        pending = false
        schedule()
      }
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { void reload() }, 500)
    }
    const off = window.electronAPI.onFilesChanged((root) => {
      if (root === repoPath) schedule()
    })
    const graphUpdated = (event: Event) => { if ((event as CustomEvent<string>).detail === repoPath) schedule() }
    window.addEventListener("vessel:git-repository-updated", graphUpdated)
    void window.electronAPI.watchStart(repoPath).then((id) => {
      if (disposed) void window.electronAPI.watchStop(id).catch(console.error)
      else {
        watchId = id
        schedule()
      }
    }).catch(console.error)
    window.addEventListener("focus", schedule)
    return () => {
      disposed = true
      clearTimeout(timer)
      off()
      window.removeEventListener("focus", schedule)
      window.removeEventListener("vessel:git-repository-updated", graphUpdated)
      if (watchId) void window.electronAPI.watchStop(watchId).catch(console.error)
      historyVersion.current++
    }
  }, [repoPath, refresh, visible])

  useGitAutoFetch(repoPath, isRepo, refresh, remotePending, visible)

  // 加载选定文件的 Diff
  useEffect(() => {
    // 历史提交和工作区共用 diffText。回到应用会刷新 status，非状态页不能在这里清空
    // 历史预览，否则同一份 patch 也会先卸载再重画，且会丢失滚动/分栏视图状态。
    if (!visible || activeTab !== "status") return
    if (!repoPath || !selectedFile || !status || statusRepoPath.current !== repoPath) {
      setDiffText("")
      return
    }
    let cancelled = false
    const isStaged = activeFileSection === "staged" && status.staged.some((f) => f.path === selectedFile.path)
    window.electronAPI.git
      .getDiff(repoPath, selectedFile.path, isStaged)
      .then((res) => { if (!cancelled) setDiffText(res.diff) })
      .catch(() => { if (!cancelled) setDiffText("") })
    return () => { cancelled = true }
  }, [repoPath, selectedFile, status, activeTab, activeFileSection, visible])

  // 提交由哈希标识且内容不可变；刷新产生的新 commits 数组不是新的选择。
  // 只按仓库/页签/选中哈希重读，保留用户在该提交内选中的文件及已显示的差异。
  const selectedCommitHash = commits[selectedCommitIndex]?.hash
  useEffect(() => {
    if (!visible || !repoPath || activeTab !== "history" || !selectedCommitHash) return
    let cancelled = false
    window.electronAPI.git
      .getCommitDetail(repoPath, selectedCommitHash)
      .then((detail) => {
        if (cancelled) return
        setCommitDetail(detail)
        if (detail.files.length > 0) {
          window.electronAPI.git
            .getDiff(repoPath, detail.files[0].path, false, selectedCommitHash)
            .then((res) => { if (!cancelled) setDiffText(res.diff) })
            .catch(() => { if (!cancelled) setDiffText("") })
        } else {
          setDiffText("")
        }
      })
      .catch(() => { if (!cancelled) setCommitDetail(null) })
    return () => { cancelled = true }
  }, [repoPath, activeTab, selectedCommitHash, visible])

  // A restored selection may be beyond the initial 150-row history page.
  useEffect(() => {
    if (!visible || activeTab !== "history" || loading || historyLoading || historyFailed || !commits.length || selectedCommitIndex < commits.length || commits.length >= commitTotal) return
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) void loadMoreHistory() })
    return () => { cancelled = true }
  }, [activeTab, loading, historyLoading, historyFailed, commits.length, commitTotal, selectedCommitIndex, visible])

  /** Selects a branch tip in the history graph (sidebar leaf click; not checkout). */
  const navigateToBranchTip = useCallback(
    (branch: string) => {
      if (!branch) return
      pendingBranchTipRef.current = branch
      branchTipLoadAttemptsRef.current = 0
      setBranchTipRequestId((value) => value + 1)
      setActiveTab("history")
      if (historyScope !== "all") {
        setHistoryScope("all")
        return
      }
      const idx = findCommitIndexForBranch(commits, branch)
      if (idx >= 0) {
        pendingBranchTipRef.current = null
        setSelectedCommitIndex(idx)
        setHistoryFocusNonce((value) => value + 1)
      }
    },
    [commits, historyScope]
  )

  // After switching to history / all-branches, keep loading until the tip row is found.
  useEffect(() => {
    const branch = pendingBranchTipRef.current
    if (!visible || !branch || activeTab !== "history" || loading || historyScope !== "all") return

    const idx = findCommitIndexForBranch(commits, branch)
    if (idx >= 0) {
      pendingBranchTipRef.current = null
      setSelectedCommitIndex(idx)
      setHistoryFocusNonce((value) => value + 1)
      return
    }

    if (commits.length === 0) return
    if (commits.length >= commitTotal || historyLoading || historyPending.current !== null) return
    if (branchTipLoadAttemptsRef.current >= 20) {
      pendingBranchTipRef.current = null
      toast.error("未在历史记录中找到该分支的尖端提交", { description: branch })
      return
    }
    branchTipLoadAttemptsRef.current += 1
    void loadMoreHistory()
  }, [activeTab, loading, historyScope, commits, commitTotal, historyLoading, branchTipRequestId, visible])

  // 待推送 (未推送到远程仓库的本地提交数) 与 待拉取 (远程仓库更新数)
  const aheadCount = Math.max(status?.ahead || 0, unpushedHashes.size)
  const branchSyncedTotal = Math.max(0, branchCommitTotal - aheadCount)
  const behindCount = status?.behind || 0

  return { repositorySettingsOpen, setRepositorySettingsOpen, terminalOpen, setTerminalOpen, repoPath, setRepoPath, libraryProjects, setLibraryProjects, isRepo, setIsRepo, activeTab, setActiveTab, loading, setLoading, remoteOperation, setRemoteOperation, remotePending, status, setStatus, branches, setBranches, commits, setCommits, unpushedHashes, setUnpushedHashes, commitTotal, setCommitTotal, branchCommitTotal, setBranchCommitTotal, historyLoading, setHistoryLoading, historyVersion, historyPending, historyFailed, setHistoryFailed, selectedCommitIndex, setSelectedCommitIndex, historyFocusNonce, navigateToBranchTip, commitDetail, setCommitDetail, historyScope, setHistoryScope, ...selection, diffText, setDiffText, stashes, setStashes, commitMessage, commitMessageReset, setCommitMessageReset, isAmend, setIsAmend, createBranchOpen, setCreateBranchOpen, branchStartPoint, setBranchStartPoint, branchNamePrefix, setBranchNamePrefix, mergeBranchOpen, setMergeBranchOpen, refresh, loadMoreHistory, aheadCount, branchSyncedTotal, behindCount }
}

export type GitRepositoryState = ReturnType<typeof useGitRepository>
