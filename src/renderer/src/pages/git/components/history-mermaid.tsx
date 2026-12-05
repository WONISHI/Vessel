import { useMemo, useRef } from "react"
import { computeGitTopology } from "./git-graph"
import type { HistoryDiagramProps } from "./history-diagram-types"
import { useDiagramSelection } from "./use-diagram-selection"
import { HEAD_LABEL, isHeadCommit } from "./history-head"

const STEP = 140
const LANE = 64
const INSET = 40

/** Rotate the regular commit topology: newest on the left, ancestors to the right. */
export default function HistoryMermaid({ commits, selectedHash, dark }: HistoryDiagramProps) {
  const root = useRef<HTMLDivElement>(null)
  const { nodes, maxColumns, labels } = useMemo(() => {
    const topology = computeGitTopology(commits)
    const byHash = new Map(commits.map(commit => [commit.hash, commit]))
    const names = new Map<string, Set<string>>()
    const inherit = (hash: string, branches: string[], onlyUnnamed = false) => {
      const visited = new Set<string>()
      let commit = byHash.get(hash)
      while (commit && !visited.has(commit.hash)) {
        visited.add(commit.hash)
        if (!onlyUnnamed || !names.has(commit.hash)) {
          const values = names.get(commit.hash) ?? new Set<string>()
          branches.forEach(branch => values.add(branch))
          names.set(commit.hash, values)
        }
        commit = byHash.get(commit.parents[0])
      }
    }
    // A branch name follows its first-parent line, not every source merged into it.
    for (const commit of commits) {
      const branches = commit.refs.filter(ref => ref !== "HEAD" && !ref.startsWith("tag:"))
        .map(ref => ref.replace(/^HEAD -> /, ""))
      if (branches.length) inherit(commit.hash, branches)
    }
    // Deleted branch tips may only have a name recorded in an explicit merge subject.
    for (const commit of commits) {
      const source = commit.parents.length === 2 ? commit.message.match(/^Merge (?:remote-tracking )?branch ['"]([^'"]+)['"]/)?.[1] : undefined
      if (source) inherit(commit.parents[1], [source], true)
    }
    const previous = new Map<number, string>()
    const labels = topology.nodes.map(node => {
      const name = [...(names.get(node.commit.hash) ?? [])].join(" · ") || "未命名分支"
      const identity = `${node.color}:${name}`
      const show = previous.get(node.column) !== identity || node.commit.refs.some(ref => ref !== "HEAD" && !ref.startsWith("tag:"))
      previous.set(node.column, identity)
      return { name, show }
    })
    return { ...topology, labels }
  }, [commits])
  useDiagramSelection(root, selectedHash)
  const foreground = dark ? "#cdd9e5" : "#24292f"
  return (
    <div ref={root} className="history-mermaid" aria-label="横向提交树">
      <svg width={Math.max(STEP, nodes.length * STEP)} height={maxColumns * LANE + INSET * 2} role="img" aria-label="提交父子关系，最新提交在左侧">
        <g fill="none" strokeWidth={2.2} strokeLinecap="round">
          {nodes.map((node, index) => node.lines.map((line, segment) => {
            const x1 = INSET + index * STEP
            const x2 = x1 + STEP
            const y1 = INSET + line.fromCol * LANE
            const y2 = INSET + line.toCol * LANE
            return <path key={`${node.commit.hash}:${segment}`} d={`M ${x1} ${y1} C ${x1 + STEP / 2} ${y1}, ${x2 - STEP / 2} ${y2}, ${x2} ${y2}`} stroke={line.color} />
          }))}
        </g>
        {nodes.map((node, index) => {
          const { commit } = node
          const head = isHeadCommit(commit)
          const x = INSET + index * STEP
          const y = INSET + node.column * LANE
          const refs = [...new Set(commit.refs.filter(ref => ref !== "HEAD").map(ref => ref.replace(/^HEAD -> /, "")))]
          const refText = refs.join(" · ")
          const branchLabel = labels[index]
          let visibleName = ""
          let labelWidth = 0
          const characterWidth = (char: string) => (char.codePointAt(0) ?? 0) > 255 ? 12 : 7
          const fullWidth = [...branchLabel.name].reduce((total, char) => total + characterWidth(char), 0)
          const textBudget = STEP - 24 - (fullWidth > STEP - 24 ? 12 : 0)
          for (const char of branchLabel.name) {
            const width = characterWidth(char)
            if (labelWidth + width > textBudget) { visibleName += "…"; labelWidth += 12; break }
            visibleName += char
            labelWidth += width
          }
          return (
            <g key={commit.hash} transform={`translate(${x}, ${y})`} data-commit-hash={commit.hash} data-head={head} data-selected={commit.hash === selectedHash} role="button" tabIndex={0} aria-label={`${head ? `${HEAD_LABEL} · ` : ""}${refText ? `${refText} · ` : ""}${commit.shortHash} · ${commit.message}`} className="history-svg-node">
              <title>{[refText, commit.hash, commit.message].filter(Boolean).join("\n")}</title>
              <circle className="history-selection-ring" r={10} fill="none" stroke={node.color} strokeWidth={1.5} />
              {head && <circle className="history-head-ring" r={8} fill="none" stroke={node.color} strokeWidth={1.5} />}
              <circle r={5} fill={node.color} />
              {head && <g aria-label="当前检出提交（HEAD）">
                <rect className="history-head-badge-background" x={-10} y={-30} width={116} height={18} rx={4} />
                <circle cx={-2} cy={-21} r={2} fill={node.color} />
                <text className="history-head-badge-text" x={5} y={-17.5} fontSize={10} fontWeight={500} fontFamily="system-ui">{HEAD_LABEL}</text>
              </g>}
              <rect x={-4} y={12} width={80} height={18} rx={3} fill={dark ? "#20242a" : "#fff"} pointerEvents="none" />
              <text y={24} fill={foreground} fontSize={12} fontFamily="ui-monospace, Menlo, monospace">{commit.shortHash || commit.hash.slice(0, 8)}</text>
              {branchLabel.show && <g transform="translate(-8, 32)" data-branch-label={branchLabel.name}>
                <title>{branchLabel.name}</title>
                <rect width={labelWidth + 18} height={22} rx={5} fill={`color-mix(in srgb, ${node.color} 5%, ${dark ? "#20242a" : "#fff"})`} stroke={node.color} strokeOpacity={.25} />
                <text x={9} y={15} fill={foreground} fontSize={11} fontFamily="system-ui">{visibleName}</text>
              </g>}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
