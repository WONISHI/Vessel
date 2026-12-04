import { afterEach, expect, it, vi } from "vitest"
import { acquireGitDiffWorker } from "@/components/core/canvas/variants/code/git-diff-worker-client"
const state = vi.hoisted(() => ({ instances: [] as { postMessage: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn>; onmessage?: (event: any) => void; onerror?: () => void }[] }))
vi.mock("@/components/core/canvas/variants/code/git-diff.worker?worker", () => ({ default: class {
  postMessage = vi.fn()
  terminate = vi.fn()
  constructor() { state.instances.push(this) }
} }))
afterEach(() => { state.instances.length = 0 })

it("shares one worker, routes results to the right editor and releases it after the last editor closes", () => {
  const one = vi.fn(), two = vi.fn()
  const first = acquireGitDiffWorker(one), second = acquireGitDiffWorker(two)
  try {
    expect(state.instances).toHaveLength(1)
    const worker = state.instances[0]
    first.post({ version: 1, original: "old", modified: "new" })
    second.post({ version: 5, original: "before", modified: "after" })
    const id = worker.postMessage.mock.calls[1][0].id
    worker.onmessage!({ data: { id, version: 5, changes: [] } })
    expect(one).not.toHaveBeenCalled()
    expect(two).toHaveBeenCalledExactlyOnceWith({ id, version: 5, changes: [] })
    first.dispose()
    expect(worker.terminate).not.toHaveBeenCalled()
    second.dispose()
    expect(worker.terminate).toHaveBeenCalledOnce()
  } finally { first.dispose(); second.dispose() }
})

it("clears results on worker failure and recovers lazily on the next edit", () => {
  const receive = vi.fn(), client = acquireGitDiffWorker(receive)
  try {
    state.instances[0].onerror!()
    expect(receive).toHaveBeenCalledWith(expect.objectContaining({ version: -1, changes: [] }))
    expect(state.instances[0].terminate).toHaveBeenCalledOnce()
    client.post({ version: 2, original: "before", modified: "after" })
    expect(state.instances).toHaveLength(2)
    expect(state.instances[1].postMessage).toHaveBeenCalledOnce()
  } finally { client.dispose() }
})
