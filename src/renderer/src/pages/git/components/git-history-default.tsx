import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { HistoryLoadMore } from "@/pages/git/components/history-load-more"
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu"
import { GitCommitContextMenu } from "./git-commit-context-menu"
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"
import { GitLog } from "@tomplum/react-git-log"
import { syncGitRefLayout } from "./git-ref-layout"
import { toGitLogEntries } from "./git-log-entries"
import { localizeCommitTime } from "./localize-commit-time"
import { useDarkAppearance } from "@/hooks/use-dark-appearance"
import { HEAD_LABEL, isHeadCommit } from "./history-head"
import "./git-log.css"
import type { GitPageModel } from "@/pages/git/hooks/use-git-page"

/** 原有提交树：保持原生分支标签、工作区索引、选择与右键交互。 */
export function DefaultGitHistoryGraph({ g }: { g: GitPageModel }) {
  const { loading, branches, commits, commitTotal, historyLoading, historyFailed, selectedCommitIndex, setSelectedCommitIndex, historyFocusNonce, loadMoreHistory, status } = g
  const dark = useDarkAppearance()
  const logRoot = useRef<HTMLDivElement>(null)
  const selectedHash = useRef<string | undefined>(undefined)
  const [contextHash, setContextHash] = useState<string>()
  const entries = useMemo(() => toGitLogEntries(commits, branches.current), [commits, branches.current])
  const indices = useMemo(() => new Map(commits.map((commit, index) => [commit.hash, index])), [commits])
  const contextIndex = contextHash ? indices.get(contextHash) : undefined
  const indexStatus = useMemo(() => {
    const files = new Map([...(status?.unstaged ?? []), ...(status?.untracked ?? []), ...(status?.staged ?? []), ...(status?.conflicts ?? [])].map((file) => [file.path, file]))
    return {
      added: [...files.values()].filter((file) => file.status === "A" || file.status === "?").length,
      deleted: [...files.values()].filter((file) => file.status === "D").length,
      modified: [...files.values()].filter((file) => file.status !== "A" && file.status !== "?" && file.status !== "D").length
    }
  }, [status])

  // The library has no locale API. Limit localisation to headings and time cells.
  useLayoutEffect(() => {
    const labels: Record<string, string> = {
      "Branch / Tag": "分支 / 标签",
      Graph: "提交图",
      "Commit message": "提交信息",
      Author: "作者",
      Timestamp: "提交时间"
    }
    const root = logRoot.current
    if (!root) return undefined
    const localize = () => {
      root.querySelectorAll("h4, [id^='react-git-log-table-header-']").forEach((heading) => {
        const label = labels[heading.textContent ?? ""]
        if (label) heading.textContent = label
      })
      root.querySelectorAll('[id^="react-git-log-table-data-timestamp-"]').forEach((cell) => {
        const current = cell.textContent ?? ""
        const translated = localizeCommitTime(current)
        if (translated !== current) cell.textContent = translated
      })
    }
    localize()
    const observer = new MutationObserver(localize)
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  })

  // Upstream accepts only one `branch` per commit. Keep the real HEAD branch
  // for graph layout, and add its tags to the native ref row instead of
  // changing branch identity (which would also change graph colours/lanes).
  useLayoutEffect(() => {
    const badges: HTMLElement[] = []
    const marked: HTMLElement[] = []
    commits.forEach((commit, index) => {
      if (!isHeadCommit(commit)) return
      const root = logRoot.current
      const node = root?.querySelector<HTMLElement>(`[id="commit-node-${commit.hash}"]`)
      const label = root?.querySelector<HTMLElement>(`[id="tag-label-${index + 1}"]`)
      const color = node ? getComputedStyle(node).borderTopColor : label ? getComputedStyle(label).borderTopColor : "#64748b"
      if (node) {
        node.dataset.vesselHeadCommit = "true"
        node.style.setProperty("--history-head-color", color)
        marked.push(node)
      }
      const message = root?.querySelector<HTMLElement>(`[id="react-git-log-table-data-commit-message-${index + 1}"]`)
      const badge = document.createElement("span")
      badge.dataset.vesselHeadLocation = commit.hash
      badge.style.setProperty("--history-head-color", color)
      badge.textContent = HEAD_LABEL
      badge.setAttribute("aria-label", "当前检出提交（HEAD）")
      badge.title = `当前检出：${commit.hash}`
      if (label) label.before(badge)
      else message?.prepend(badge)
      if (badge.isConnected) badges.push(badge)
      if (!label) return
      for (const ref of commit.refs.filter((ref) => ref.startsWith("tag:"))) {
        const name = ref.replace(/^tag:\s*/, "")
        const badge = label.cloneNode(false) as HTMLElement
        badge.removeAttribute("id")
        badge.removeAttribute("data-testid")
        badge.dataset.vesselHeadTag = name
        badge.title = `标签：${name}`
        badge.textContent = name
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        icon.setAttribute("viewBox", "0 0 24 24")
        icon.setAttribute("width", "16")
        icon.setAttribute("height", "16")
        icon.setAttribute("fill", "none")
        icon.setAttribute("stroke", "currentColor")
        icon.setAttribute("stroke-width", "2")
        icon.setAttribute("aria-hidden", "true")
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
        path.setAttribute("d", "M20 13 13 20a2 2 0 0 1-3 0L2 12V2h10l8 8a2 2 0 0 1 0 3ZM7 7h.01")
        icon.append(path)
        badge.append(icon)
        label.before(badge)
        badges.push(badge)
      }
    })
    return () => {
      badges.forEach((badge) => badge.remove())
      marked.forEach(node => { delete node.dataset.vesselHeadCommit; node.style.removeProperty("--history-head-color") })
    }
  })

  useLayoutEffect(() => {
    const root = logRoot.current
    if (!root) return
    let frame = 0
    const sync = () => syncGitRefLayout(root, ["index", ...commits.map((commit) => commit.hash)])
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(sync)
    }
    sync()
    const resize = new ResizeObserver(schedule)
    resize.observe(root)
    const log = root.querySelector("#react-git-log")
    for (const column of Array.from(log?.children ?? []).slice(0, 2)) resize.observe(column)
    // The graph can add virtual lanes without resizing its outer column.
    const changes = new MutationObserver(schedule)
    if (log?.children[1]) changes.observe(log.children[1], { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] })
    if (log?.children[0]) changes.observe(log.children[0], { childList: true, subtree: true, characterData: true })
    window.addEventListener("resize", schedule)
    window.visualViewport?.addEventListener("resize", schedule)
    document.fonts?.addEventListener("loadingdone", schedule)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      changes.disconnect()
      window.removeEventListener("resize", schedule)
      window.visualViewport?.removeEventListener("resize", schedule)
      document.fonts?.removeEventListener("loadingdone", schedule)
    }
  })

  useEffect(() => {
    const hash = commits[selectedCommitIndex]?.hash
    if (!hash) return
    const node = logRoot.current?.querySelector<HTMLElement>(`[id="commit-node-${hash}"]`)
    // The library has no controlled selection prop. Drive its public node click
    // so sidebar navigation highlights the same native row and graph node.
    if (node && selectedHash.current !== hash) {
      selectedHash.current = hash
      node.click()
    }
    if (historyFocusNonce) node?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [commits, selectedCommitIndex, historyFocusNonce])

  return (
    <>
      <ScrollArea className="min-w-0 flex-1 min-h-0 [&_[data-radix-scroll-area-viewport]>div]:!block">
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              ref={logRoot}
              className="git-log-demo"
              onContextMenuCapture={(event) => {
                const target = event.target as HTMLElement
                const row = target.closest('[id^="react-git-log-table-row-"]')
                const graphCell = target.closest('[id^="graph-column-row-"]')
                const rowNumber = row?.id.match(/row-(\d+)$/)?.[1] ?? graphCell?.id.match(/row-(\d+)-/)?.[1]
                const node = rowNumber === undefined ? null : logRoot.current?.querySelector<HTMLElement>(`[id^="graph-column-row-${rowNumber}-col-"] [id^="commit-node-"][role="button"]`)
                const hash = node?.id.slice("commit-node-".length)
                const index = hash ? indices.get(hash) : undefined
                if (index === undefined) {
                  event.preventDefault()
                  return
                }
                setContextHash(hash)
                setSelectedCommitIndex(index)
              }}
            >
              {commits.length > 0 && (
                <GitLog
                  entries={entries}
                  currentBranch={branches.current || "HEAD"}
                  theme={dark ? "dark" : "light"}
                  colours={dark ? "rainbow-dark" : "rainbow-light"}
                  showHeaders
                  showGitIndex
                  indexStatus={indexStatus}
                  defaultGraphWidth={120}
                  rowSpacing={0}
                  onSelectCommit={(commit) => {
                    selectedHash.current = commit?.hash
                    if (commit?.hash === "index") {
                      g.setActiveTab("status")
                      return
                    }
                    const index = commit && indices.get(commit.hash)
                    if (index !== undefined) setSelectedCommitIndex(index)
                  }}
                >
                  <GitLog.Tags />
                  <GitLog.GraphHTMLGrid
                    nodeSize={14}
                    nodeTheme="default"
                    breakPointTheme="dot"
                  />
                  <GitLog.Table />
                </GitLog>
              )}
            </div>
          </ContextMenuTrigger>
          {contextIndex !== undefined && (
            <GitCommitContextMenu
              g={g}
              c={commits[contextIndex]}
              idx={contextIndex}
            />
          )}
        </ContextMenu>
        <HistoryLoadMore
          loaded={commits.length}
          total={commitTotal}
          loading={historyLoading}
          failed={historyFailed}
          paused={loading}
          onLoad={() => void loadMoreHistory()}
        />
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </>
  )
}
