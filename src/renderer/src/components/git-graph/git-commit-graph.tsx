import { useId, useLayoutEffect, useRef } from "react"
import type { RefObject } from "react"
import { Graph } from "./upstream/graph"
import { GraphStyle, GraphUncommittedChangesStyle } from "./upstream/types"
import type { GitCommit } from "./upstream/types"
import { GRAPH_COLOURS } from "./graph-config"
import licenseUrl from "./upstream/LICENSE?url"
import "./upstream/graph.css"

export interface GraphLayout { width: number; colours: string[]; muted: boolean[] }
export interface GitCommitGraphProps {
  commits: readonly GitCommit[]
  head: string | null
  rowHeight?: number
  angular?: boolean
  firstParentOnly?: boolean
  fitToColumn?: boolean
  engineRef?: RefObject<Graph | null>
  onLayout?: (layout: GraphLayout) => void
  onSelect?: (index: number) => void
}

/** Original SVG renderer and complete topology engine; no VS Code or Vessel API dependency. */
export function GitCommitGraph({ commits, head, rowHeight = 24, angular = false, firstParentOnly = false, fitToColumn = false, engineRef, onLayout, onSelect }: GitCommitGraphProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "")
  const host = useRef<HTMLDivElement>(null)
  const layoutCallback = useRef(onLayout)
  useLayoutEffect(() => { layoutCallback.current = onLayout })
  useLayoutEffect(() => {
    const element = host.current!
    const surface = element.parentElement!
    surface.classList.add("original-graph-surface")
    GRAPH_COLOURS.forEach((colour, index) => surface.style.setProperty(`--git-graph-color${index}`, colour))
    const viewport = element.closest<HTMLElement>("[data-radix-scroll-area-viewport]") ?? element.parentElement!
    const graph = new Graph(element, viewport, {
      colours: GRAPH_COLOURS, style: angular ? GraphStyle.Angular : GraphStyle.Rounded,
      grid: { x: 16, y: rowHeight, offsetX: 16, offsetY: rowHeight / 2, expandY: 250 },
      uncommittedChanges: GraphUncommittedChangesStyle.OpenCircleAtTheUncommittedChanges
    }, { mergeCommits: true, commitsNotAncestorsOfHead: false })
    if (engineRef) engineRef.current = graph
    graph.loadCommits(commits, head, Object.fromEntries(commits.map((commit, index) => [commit.hash, index])), firstParentOnly)
    if (commits.length) graph.render(null)
    if (fitToColumn && commits.length) {
      // Preserve row heights while fitting every lane into the responsive graph column.
      const svg = element.querySelector("svg")!
      svg.setAttribute("viewBox", `0 0 ${Math.max(64, graph.getContentWidth())} ${graph.getHeight(null)}`)
      svg.setAttribute("preserveAspectRatio", "none")
    }
    layoutCallback.current?.({ width: Math.max(64, graph.getContentWidth()), colours: graph.getVertexColours().map(index => GRAPH_COLOURS[index]), muted: graph.getMutedCommits(head) })
    const close = () => graph.closeTooltip()
    viewport.addEventListener("scroll", close, { passive: true })
    return () => { viewport.removeEventListener("scroll", close); graph.dispose(); surface.classList.remove("original-graph-surface"); if (engineRef) engineRef.current = null }
  }, [commits, head, rowHeight, angular, firstParentOnly, fitToColumn])
  return <div ref={host} id={`original-git-graph-${id}`} className="original-commit-graph" data-upstream-license={licenseUrl} aria-label="提交树" onClick={event => {
    const index = (event.target as Element).closest<SVGElement>("circle[data-id]")?.dataset.id
    if (index !== undefined) onSelect?.(Number(index))
  }} />
}
