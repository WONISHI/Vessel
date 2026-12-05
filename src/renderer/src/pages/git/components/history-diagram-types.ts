import type { GitCommitItem } from "@vessel/type"
export interface HistoryDiagramProps {
  commits: GitCommitItem[]
  currentBranch: string
  selectedHash?: string
  dark: boolean
}
