import type { GitCommitItem } from "@vessel/type"

export const HISTORY_DIAGRAM_PAGE_SIZE = 120
export type HistoryGraphStyle = "default" | "gitgraph" | "mermaid"
export const historyGraphStyles: { id: HistoryGraphStyle; label: string }[] = [
  { id: "default", label: "默认" },
  { id: "gitgraph", label: "Gitgraph React" },
  { id: "mermaid", label: "横向提交树" }
]

/** SVG libraries lay out every node. Bound only the diagram, keeping the complete loaded list selectable. */
export function historyDiagramWindow(commits: GitCommitItem[], selectedIndex: number, pageSize = HISTORY_DIAGRAM_PAGE_SIZE) {
  const index = Math.max(0, Math.min(selectedIndex, Math.max(0, commits.length - 1)))
  const start = Math.floor(index / pageSize) * pageSize
  return { start, commits: commits.slice(start, start + pageSize) }
}

/** Topological order must come from parent links, not commit dates (clocks may be skewed). */
export function chronologicalCommits(commits: GitCommitItem[]) {
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]))
  const done = new Set<string>(),
    visiting = new Set<string>(),
    ordered: GitCommitItem[] = []
  const visit = (commit: GitCommitItem) => {
    if (done.has(commit.hash)) return
    if (visiting.has(commit.hash)) throw new Error("提交父子关系存在循环")
    visiting.add(commit.hash)
    for (const hash of commit.parents ?? []) {
      const parent = byHash.get(hash)
      if (parent) visit(parent)
    }
    visiting.delete(commit.hash)
    done.add(commit.hash)
    ordered.push(commit)
  }
  for (const commit of [...commits].reverse()) visit(commit)
  return ordered
}

export function toGitgraphImport(commits: GitCommitItem[]) {
  const ordered = chronologicalCommits(commits)
  const hashes = new Set(commits.map((commit) => commit.hash))
  const parents = new Set(commits.flatMap((commit) => commit.parents ?? []))
  return ordered.reverse().map((commit) => ({
    hash: commit.hash,
    subject: commit.message,
    body: "",
    author: { name: commit.author, email: commit.email },
    // A page boundary is not a root in the repository. Omit edges whose endpoint is
    // outside this window; the UI explicitly marks this as a bounded diagram.
    parents: (commit.parents ?? []).filter((hash) => hashes.has(hash)),
    refs: [
      ...commit.refs.flatMap((ref) => (ref.startsWith("HEAD -> ") ? ["HEAD", ref.slice(8)] : [ref])),
      // The library hides unreferenced tips. Give every such window endpoint a
      // visibly synthetic layout anchor; never move HEAD/currentBranch to an old page.
      ...(!parents.has(commit.hash) && !commit.refs.some((ref) => ref !== "HEAD" && !ref.startsWith("tag:")) ? [`图示端点 · ${commit.shortHash || commit.hash.slice(0, 8)}`] : [])
    ]
  }))
}

// Encode data inside Mermaid's quoted labels. Never interpolate commit text as commands,
// branch identifiers, click callbacks, directives, or raw HTML.
const label = (value: string) =>
  value
    .replace(/#/g, "#35;")
    .replace(/%/g, "#37;")
    .replace(/&/g, "#38;")
    .replace(/"/g, "#quot;")
    .replace(/</g, "#60;")
    .replace(/>/g, "#62;")
    .replace(/[\r\n\\]/g, " ")

export function toMermaidHistory(commits: GitCommitItem[]) {
  const ordered = chronologicalCommits(commits)
  const ids = new Map(ordered.map((commit, index) => [commit.hash, `c${index}`]))
  const hashes = new Map([...ids].map(([hash, id]) => [id, hash]))
  const parents = new Map(ordered.map((commit) => [commit.hash, (commit.parents ?? []).filter((hash) => ids.has(hash))]))
  const roots = ordered.filter((commit) => !parents.get(commit.hash)!.length)
  // GitGraph supports two-parent merges only; keep every edge for octopus merges.
  if (ordered.some((commit) => parents.get(commit.hash)!.length > 2)) {
    const lines = ["flowchart BT"]
    for (const commit of ordered) {
      const text = `${commit.shortHash || commit.hash.slice(0, 8)} · ${commit.message.slice(0, 64)}`
      lines.push(`${ids.get(commit.hash)}["${label(text)}"]`)
      for (const parent of parents.get(commit.hash)!) lines.push(`${ids.get(parent)} --> ${ids.get(commit.hash)}`)
    }
    return { kind: "flowchart" as const, source: lines.join("\n"), hashes }
  }
  const lines = ["gitGraph LR:"]
  // Create root lanes while HEAD is still empty. Their first commits then have
  // no parents, even when a page boundary cuts across several histories.
  const rootBranches = new Map(roots.map((commit, index) => [commit.hash, `lane${index}`]))
  for (let index = 1; index < roots.length; index++) lines.push(`branch lane${index}`)
  const remaining = new Map(ordered.map((commit) => [commit.hash, 0]))
  for (const list of parents.values()) for (const hash of list) remaining.set(hash, remaining.get(hash)! + 1)
  const anchors = new Map<string, string>()
  const branchLabels = new Map<string, string>()
  const directLabels = new Map<string, string>()
  const laneNames = new Map<string, Set<string>>()
  const branchNames = (commit: GitCommitItem) => commit.refs
    .filter((ref) => ref !== "HEAD" && !/^tag:\s*/.test(ref))
    .map((ref) => ref.replace(/^HEAD -> /, ""))
  // Refs live at tips. Carry their names along first-parent ancestry only:
  // following merge parents would incorrectly label an unnamed side branch.
  const ancestryNames = new Map<string, Set<string>>()
  const byHash = new Map(ordered.map((commit) => [commit.hash, commit]))
  const seeds = ordered.flatMap(tip => {
    const result = [{ tip, names: branchNames(tip) }]
    const mergedName = tip.parents.length === 2 ? tip.message.match(/^Merge (?:remote-tracking )?branch ['"]([^'"]+)['"]/)?.[1] : undefined
    const mergedTip = mergedName ? byHash.get(tip.parents[1]) : undefined
    if (mergedTip) result.push({ tip: mergedTip, names: [`${mergedName}（合并记录）`] })
    return result
  })
  for (const { tip, names } of seeds) {
    if (!names.length) continue
    let ancestor: GitCommitItem | undefined = tip
    while (ancestor) {
      const inherited = ancestryNames.get(ancestor.hash) ?? new Set<string>()
      for (const name of names) inherited.add(name)
      ancestryNames.set(ancestor.hash, inherited)
      ancestor = byHash.get(ancestor.parents?.[0])
    }
  }
  let nextBranch = Math.max(0, roots.length - 1)
  for (const commit of ordered) {
    const list = parents.get(commit.hash)!
    let branch = list.length ? anchors.get(list[0])! : rootBranches.get(commit.hash)!
    if (!list.length) lines.push(`checkout ${branch}`)
    if (list.length) {
      lines.push(`checkout ${branch}`)
      // Keep a fork/merge source anchored until its last child has been replayed.
      // This also handles merges whose second parent is an ancestor of the first.
      if (remaining.get(list[0])! > 1) {
        branch = `lane${++nextBranch}`
        lines.push(`branch ${branch}`)
      }
    }
    const tag = commit.shortHash || commit.hash.slice(0, 8)
    const suffix = `id: "${ids.get(commit.hash)}" tag: "${label(tag)}"`
    if (list.length === 2) lines.push(`merge ${anchors.get(list[1])} ${suffix}`)
    else lines.push(`commit ${suffix}`)
    anchors.set(commit.hash, branch)
    const direct = branchNames(commit)
    const names = direct.length ? direct : [...(ancestryNames.get(commit.hash) ?? [])]
    const previous = laneNames.get(branch)
    laneNames.set(branch, new Set(previous ? names.filter(name => previous.has(name)) : names))
    if (direct.length) directLabels.set(branch, direct.join(" · "))
    for (const parent of list) remaining.set(parent, remaining.get(parent)! - 1)
  }
  for (const [branch, names] of laneNames) if (names.size) branchLabels.set(branch, [...names].join(" · "))
  for (const [branch, name] of directLabels) branchLabels.set(branch, name)
  return { kind: "gitgraph" as const, source: lines.join("\n"), hashes, branchLabels }
}
