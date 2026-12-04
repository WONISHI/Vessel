import DiffWorker from "./git-diff.worker?worker"
import type { GitDiffRequest, GitDiffResponse } from "./git-line-diff"

let worker: Worker | undefined
let sequence = 0
const clients = new Map<number, (result: GitDiffResponse) => void>()

/** All mounted editors share one lazy worker; closing the last editor releases it. */
function ensureWorker() {
  if (!worker) {
    worker = new DiffWorker()
    worker.onmessage = ({ data }: MessageEvent<GitDiffResponse>) => clients.get(data.id)?.(data)
    worker.onerror = () => {
      worker?.terminate(); worker = undefined
      clients.forEach((callback, id) => callback({ id, version: -1, changes: [] }))
    }
  }
  return worker
}

export function acquireGitDiffWorker(receive: (result: GitDiffResponse) => void) {
  ensureWorker()
  const id = ++sequence
  clients.set(id, receive)
  return {
    post: (request: Omit<GitDiffRequest, "id">) => ensureWorker().postMessage({ ...request, id } satisfies GitDiffRequest),
    dispose: () => { clients.delete(id); if (!clients.size) { worker?.terminate(); worker = undefined } }
  }
}
