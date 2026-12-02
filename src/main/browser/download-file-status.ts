import type { BrowserDownloadEntry } from "@vessel/type"
import { stat } from "node:fs/promises"

/** Check duplicate paths once and cap filesystem concurrency for large histories. */
export async function downloadFileStatuses(entries: BrowserDownloadEntry[]): Promise<BrowserDownloadEntry[]> {
  const paths = [...new Set(entries.map(entry => entry.path))]
  const statuses = new Map<string, NonNullable<BrowserDownloadEntry["fileStatus"]>>()
  let next = 0
  await Promise.all(Array.from({ length: Math.min(8, paths.length) }, async () => {
    while (next < paths.length) {
      const path = paths[next++]
      try { statuses.set(path, (await stat(path)).isFile() ? "available" : "missing") }
      catch (error) { statuses.set(path, ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "") ? "missing" : "unavailable") }
    }
  }))
  return entries.map(entry => ({ ...entry, fileStatus: statuses.get(entry.path) }))
}
