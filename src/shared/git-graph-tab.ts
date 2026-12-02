/** Virtual editor tab: never treated as a file on disk. */
export const gitGraphTabPath = (root: string) => `vessel-git-graph:${encodeURIComponent(root)}`
export function gitGraphTabRoot(path: string): string | undefined {
  if (!path.startsWith("vessel-git-graph:")) return undefined
  try { return decodeURIComponent(path.slice("vessel-git-graph:".length)) || undefined } catch { return undefined }
}
