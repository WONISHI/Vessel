import { OriginalGitGraphView } from "@/components/git-graph/original-view"

/** Project-bound instance of the complete upstream Git Graph Webview. */
export default function GitGraphCanvas({ root }: { root: string }) {
  return <OriginalGitGraphView key={root} root={root} />
}
