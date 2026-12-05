import { afterEach, expect, it, vi } from "vitest"
import { requestLinkedTags, requestAutoClosingTag, requestEmmetCompletions, releaseLinkedTags } from "@/components/core/canvas/variants/code/linked-tag-worker-client"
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

it("routes auto-closing requests and returns the worker's tag result", async () => {
  const owner = Symbol()
  try {
    const result = requestAutoClosingTag(owner, 1, "<div>", 5)
    const worker = state.workers[0]
    const job = worker.postMessage.mock.lastCall![0]
    expect(job).toMatchObject({ source: "<div>", offset: 5 })
    worker.onmessage!({ data: { id: job.id, pairs: [], closingTag: "</div>" } })
    expect(await result).toBe("</div>")
  } finally { releaseLinkedTags(owner) }
})

it("shares the worker with Emmet completion requests and releases them with their owner", async () => {
  const owner = Symbol()
  try {
    const result = requestEmmetCompletions(owner, 1, "html", 4, { indent: "  ", newline: "\n" })
    const worker = state.workers[0]
    const job = worker.postMessage.mock.lastCall![0]
    expect(job).toMatchObject({ source: "html", offset: 4, emmet: { indent: "  ", newline: "\n" } })
    const completions = [{ label: "html", text: "<html></html>", start: 0, end: 4 }]
    worker.onmessage!({ data: { id: job.id, pairs: [], completions } })
    expect(await result).toEqual(completions)
  } finally { releaseLinkedTags(owner) }
})
