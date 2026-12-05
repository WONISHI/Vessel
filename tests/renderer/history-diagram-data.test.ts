import { expect, it } from "vitest"
import type { GitCommitItem } from "@vessel/type"
import { chronologicalCommits, historyDiagramWindow, toGitgraphImport, toMermaidHistory } from "@/pages/git/components/history-diagram-data"

const commit = (hash: string, parents: string[] = [], refs: string[] = []): GitCommitItem => ({ hash, shortHash: hash, parents, refs, message: `提交 ${hash}`, author: "Test", email: "test@example.com", date: "2026/12/4", timestamp: 0 })
const fork = [commit("merge", ["main", "side"], ["HEAD -> master", "tag: v1"]), commit("side", ["base"]), commit("main", ["base"]), commit("base", ["outside-page"])]

it("orders by ancestry, bounds the SVG around the selected commit, and keeps real refs/merge edges", () => {
  const unordered = [fork[0], fork[3], fork[1], fork[2]]
  const ordered = chronologicalCommits(unordered)
  for (const child of ordered)
    for (const parent of child.parents.filter((hash) => ordered.some((item) => item.hash === hash))) {
      expect(ordered.findIndex((item) => item.hash === parent)).toBeLessThan(ordered.indexOf(child))
    }
  const imported = toGitgraphImport(unordered)
  expect(imported[0]).toMatchObject({ hash: "merge", parents: ["main", "side"], refs: ["HEAD", "master", "tag: v1"] })
  expect(imported.at(-1)?.parents).toEqual([])
  const noRefs = toGitgraphImport([commit("one"), commit("two")])
  expect(noRefs.flatMap((item) => item.refs).sort()).toEqual(["图示端点 · one", "图示端点 · two"])
  const full = Array.from({ length: 350 }, (_, index) => commit(`c${index}`))
  expect(historyDiagramWindow(full, 244)).toEqual({ start: 240, commits: full.slice(240) })
})

it("replays Mermaid GitGraph without adding or changing parent edges", async () => {
  const mermaid = (await import("mermaid")).default
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", gitGraph: { mainBranchName: "lane0" } })
  for (const commits of [fork, [commit("tip", ["left", "root"]), commit("left", ["root"]), commit("root")],
    [commit("one"), commit("two")],
    [commit("merge", ["left", "right"]), commit("left", ["outside-left"]), commit("right", ["outside-right"])],
    [commit("merge", ["left", "right"]), commit("left", ["base"]), commit("right", ["base"]), commit("other"), commit("base")]
  ]) {
    const graph = toMermaidHistory(commits)
    expect(graph.kind).toBe("gitgraph")
    expect(graph.source).toMatch(/^gitGraph LR:/)
    const diagram = await mermaid.mermaidAPI.getDiagramFromText(graph.source)
    const db = diagram.db as unknown as { getCommits(): Map<string, { id: string; parents: string[] }> }
    const actual = db.getCommits()
    expect(actual.size).toBe(commits.length)
    const loaded = new Set(commits.map((item) => item.hash))
    for (const node of actual.values()) {
      const hash = graph.hashes.get(node.id)!
      expect(node.parents.map((id) => graph.hashes.get(id))).toEqual(commits.find((item) => item.hash === hash)!.parents.filter((parent) => loaded.has(parent)))
    }
  }
})

it("uses Mermaid topology for octopus merges with data-safe labels", async () => {
  const mermaid = (await import("mermaid")).default
  for (const commits of [
    [commit("merge", ["a", "b", "c"]), commit("a"), commit("b"), commit("c")]
  ]) {
    commits[0].message = '"\nclick c0 "javascript:alert(1)"\n<script>unsafe</script>'
    const graph = toMermaidHistory(commits)
    expect(graph.kind).toBe("flowchart")
    expect(graph.source).not.toContain("<script>")
    expect(await mermaid.parse(graph.source)).toBeTruthy()
    for (const parent of commits[0].parents) {
      const entries = [...graph.hashes]
      expect(graph.source).toContain(`${entries.find(([, hash]) => hash === parent)![0]} --> ${entries.find(([, hash]) => hash === commits[0].hash)![0]}`)
    }
  }
  const directives = toMermaidHistory([commit("tip", [], ['tag: %%{init: {"securityLevel":"loose"}}%%'])])
  expect(directives.source).not.toContain("%%{")
  expect(await mermaid.parse(directives.source)).toBeTruthy()
})

 it("associates Mermaid layout lanes with actual branch refs", () => {
  const graph = toMermaidHistory(fork)
  expect([...graph.branchLabels!.values()]).toContain("master")
  expect([...graph.branchLabels!.values()].join(" ")).not.toContain("tag:")
  expect(historyDiagramWindow(fork, 3, 2)).toEqual({ start: 2, commits: fork.slice(2) })
})


it("labels historical mainline tracks from tip refs without assigning that branch to merge sources", () => {
  const graph = toMermaidHistory(fork)
  // A layout lane shared with an unnamed merge source must not inherit master.
  const sideId = [...graph.hashes].find(([, hash]) => hash === "side")![0]
  const lines = graph.source.split("\n")
  const sideLine = lines.findIndex(line => line.includes(`id: "${sideId}"`))
  const sideLane = lines.slice(0, sideLine).reverse().find(line => /^(branch|checkout) /.test(line))!.split(" ")[1]
  expect(graph.branchLabels?.has(sideLane)).toBe(false)
  expect([...graph.branchLabels!.values()]).toContain("master")
})


it("uses an explicit merge record to name an otherwise unreferenced historical branch", () => {
  const items = fork.map(item => ({ ...item }))
  items[0].message = "Merge branch 'feature/test' into master"
  const graph = toMermaidHistory(items)
  expect([...graph.branchLabels!.values()]).toContain("feature/test（合并记录）")
})
