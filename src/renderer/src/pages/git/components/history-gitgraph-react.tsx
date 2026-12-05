import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { Gitgraph, TemplateName, templateExtend, type CommitOptions, type GitgraphProps } from "@vamosdalian/gitgraph-react"
import { toGitgraphImport } from "./history-diagram-data"
import type { HistoryDiagramProps } from "./history-diagram-types"
import { useDiagramSelection } from "./use-diagram-selection"
import { useHistoryRowWindow } from "./use-history-row-window"
import { HEAD_LABEL, isHeadCommit } from "./history-head"
import { HistoryCommitRefs } from "./history-commit-refs"

type RenderCommit = Parameters<NonNullable<CommitOptions["renderDot"]>>[0]
type GraphAPI = Parameters<Extract<GitgraphProps, { children: unknown }>["children"]>[0]
const PersistentGitgraph = memo(Gitgraph)

export default function HistoryGitgraphReact({ commits, currentBranch, selectedHash, dark }: HistoryDiagramProps) {
  const root = useRef<HTMLDivElement>(null)
  const rowWindow = useHistoryRowWindow(root)
  const graphAPI = useRef<GraphAPI | null>(null)
  const initializeGraph = useCallback((api: GraphAPI) => { graphAPI.current = api }, [])
  const [geometry, setGeometry] = useState<{ width: number; positions: Record<string, number> }>({ width: 96, positions: {} })
  const data = useMemo(() => {
    // A merge remains a merge when some of its parents are outside the loaded range.
    const merges = new Set(commits.filter(commit => (commit.parents?.length ?? 0) > 1).map(commit => commit.hash))
    const head = commits.find(isHeadCommit)?.hash
    return toGitgraphImport(commits).map(commit => ({ ...commit, merge: merges.has(commit.hash), head: commit.hash === head }))
  }, [commits])
  const options = useMemo(
    () => ({
      primaryBranch: currentBranch || "HEAD",
      template: templateExtend(TemplateName.Metro, {
        colors: dark ? ["#79c0ff", "#d2a8ff", "#7ee787", "#ffa657", "#ff7b72"] : ["#2563eb", "#8b5cf6", "#16a34a", "#d97706", "#ef4444"],
        branch: { spacing: 24, lineWidth: 2, label: { display: false } },
        commit: { spacing: 36, dot: { size: 5 }, message: { display: false } }
      })
    }),
    [dark, currentBranch]
  )
  useDiagramSelection(root, selectedHash)
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    let frame = 0
    const sync = () => {
      frame = 0
      const positions: Record<string, number> = {}
      let width = 96
      for (const dot of element.querySelectorAll<SVGElement>("[data-history-dot]")) {
        positions[dot.dataset.commitHash!] = Number(dot.dataset.rowY)
        width = Math.max(width, Number(dot.dataset.rowX) + 40)
      }
      const headColor = element.querySelector('[data-history-dot][data-head="true"] .history-commit-dot')?.getAttribute("stroke")
      if (headColor) element.style.setProperty("--history-head-color", headColor)
      else element.style.removeProperty("--history-head-color")
      const svg = element.querySelector(".history-table-graph svg")
      if (svg && Object.keys(positions).length) {
        const height = Math.max(...Object.values(positions)) + 36
        svg.setAttribute("viewBox", `0 0 ${width} ${height}`)
        svg.setAttribute("preserveAspectRatio", "none")
      }
      if (Object.keys(positions).length) setGeometry((previous) => (previous.width === width && JSON.stringify(previous.positions) === JSON.stringify(positions) ? previous : { width, positions }))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync)
    }
    const observer = new MutationObserver(records => {
      // Virtual metadata rows change on scroll; only SVG changes need geometry work.
      if (records.some(record => record.target instanceof SVGElement || [...record.addedNodes, ...record.removedNodes].some(node => node instanceof SVGElement || (node instanceof Element && Boolean(node.querySelector("svg")))))) schedule()
    })
    observer.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-row-y", "data-row-x"] })
    schedule()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])
  // Keep the SVG and keyed commit nodes alive when older history is appended.
  const key = JSON.stringify([dark, currentBranch])
  const signature = useMemo(() => JSON.stringify(data), [data])
  const renderDot = useCallback((commit: RenderCommit, merge: boolean, head: boolean) => {
    const color = commit.style.dot.color || (dark ? "#79c0ff" : "#2563eb")
    return (
      <g
        data-commit-hash={commit.hash}
        data-history-dot=""
        data-commit-kind={merge ? "merge" : "commit"}
        data-head={head}
        data-row-x={commit.x}
        data-row-y={commit.y}
        role="button"
        tabIndex={0}
        aria-label={`${commit.hashAbbrev} ${commit.subject}`}
        className="history-svg-node"
      >
        <title>{head ? `${HEAD_LABEL}\n${commit.subject}` : commit.subject}</title>
        {head && <circle className="history-head-ring" cx={5} cy={5} r={8} fill="none" stroke={color} strokeWidth={1.5} />}
        <circle
          className="history-selection-ring"
          cx={5}
          cy={5}
          r={10}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
        />
        <circle
          className="history-commit-dot"
          cx={5}
          cy={5}
          r={6}
          fill={`color-mix(in srgb, ${color} 12%, ${dark ? "#20242a" : "#fff"})`}
          stroke={color}
          strokeWidth={1.5}
        />
        {merge && <circle className="history-merge-core" cx={5} cy={5} r={2.5} fill={color} />}
      </g>
    )
  }, [dark])
  useLayoutEffect(() => {
    const entries = JSON.parse(signature) as typeof data
    graphAPI.current?.import(entries.map(({ merge, head, ...commit }) => ({ ...commit, refs: commit.refs.filter(ref => !ref.startsWith("tag:")), renderDot: node => renderDot(node, merge, head), renderMessage: () => <g /> })))
  }, [signature, key, renderDot])
  const height = Math.max(commits.length * 36, ...Object.values(geometry.positions).map((y) => y + 36))
  const columns = "var(--history-ref-width) var(--history-graph-width) minmax(0, 1fr) min(120px, 10cqw) min(160px, 16cqw)"
  return (
    <div
      ref={root}
      className="history-gitgraph-react history-gitgraph-table"
      style={{ "--history-columns": columns, "--history-natural-graph-width": `${geometry.width}px` } as CSSProperties}
      aria-label="Gitgraph React 提交树"
    >
      <div
        className="history-table-heading"
        role="row"
      >
        {["分支 / 标签", "提交图", "提交信息", "作者", "提交时间"].map((label) => (
          <div
            key={label}
            role="columnheader"
          >
            {label}
          </div>
        ))}
      </div>
      <div
        className="history-table-body"
        style={{ height }}
      >
        {commits.map((commit, index) => ({ commit, top: geometry.positions[commit.hash] ?? index * 36 }))
          .filter(({ commit, top }) => !rowWindow || commit.hash === selectedHash || (top >= rowWindow.start * 36 && top < rowWindow.end * 36))
          .map(({ commit, top }) => (
          <div
            key={commit.hash}
            role="button"
            tabIndex={0}
            aria-label={`${commit.shortHash} ${commit.message}`}
            data-commit-hash={commit.hash}
            data-head={isHeadCommit(commit)}
            className="history-table-row"
            style={{ top }}
          >
            <div className="history-table-refs">
              <HistoryCommitRefs refs={commit.refs} currentBranch={currentBranch} />
            </div>
            <div aria-hidden="true" />
            <div
              className="history-table-message"
              title={commit.message}
            >
              <span className="history-table-hash">{commit.shortHash}</span>
              {isHeadCommit(commit) && <span className="history-head-label" aria-label="当前检出提交（HEAD）">{HEAD_LABEL}</span>}
              <span>{commit.message}</span>
            </div>
            <div
              className="history-table-muted"
              title={commit.email || commit.author}
            >
              {commit.author}
            </div>
            <div
              className="history-table-muted"
              title={commit.date}
            >
              {commit.date}
            </div>
          </div>
        ))}
        <div
          className="history-table-graph"
          style={{ left: "var(--history-ref-width)", width: "var(--history-graph-width)", height }}
        >
          <PersistentGitgraph
            key={key}
            options={options}
          >
            {initializeGraph}
          </PersistentGitgraph>
        </div>
      </div>
    </div>
  )
}
