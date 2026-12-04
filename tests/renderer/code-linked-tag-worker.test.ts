import { afterEach, expect, it, vi } from "vitest"
import { requestLinkedTags, releaseLinkedTags } from "@/components/core/canvas/variants/code/linked-tag-worker-client"
const state = vi.hoisted(() => ({ workers: [] as any[] }))
vi.mock("@/components/core/canvas/variants/code/linked-tag.worker?worker", () => ({ default: class {
  postMessage = vi.fn(); terminate = vi.fn(); onmessage?: (event: any) => void; onerror?: () => void
  constructor() { state.workers.push(this) }
} }))
afterEach(() => { state.workers.length = 0 })
it("coalesces queued model versions, serializes parsing and releases work on disposal", async () => {
  const owner = Symbol(), other = Symbol()
  try {
    const first = requestLinkedTags(owner, 1, "v1")
    const old = requestLinkedTags(owner, 1, "v2")
    const latest = requestLinkedTags(owner, 1, "v3")
    const next = requestLinkedTags(other, 1, "other")
    expect(await old).toEqual([])
    expect(state.workers).toHaveLength(1)
    const worker = state.workers[0]
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
    const finish = (pairs: unknown[]) => worker.onmessage!({ data: { id: worker.postMessage.mock.lastCall![0].id, pairs } })
    finish([]); await first
    expect(worker.postMessage.mock.lastCall![0].source).toBe("v3")
    const pairs = [[{ start: 0, length: 1 }, { start: 3, length: 1 }]]
    finish(pairs); expect(await latest).toEqual(pairs)
    expect(worker.postMessage.mock.lastCall![0].source).toBe("other")
    releaseLinkedTags(other)
    expect(await next).toEqual([])
    expect(worker.terminate).toHaveBeenCalled()
  } finally { releaseLinkedTags(owner); releaseLinkedTags(other) }
})
