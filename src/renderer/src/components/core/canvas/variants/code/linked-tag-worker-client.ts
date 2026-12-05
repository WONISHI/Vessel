import TagWorker from "./linked-tag.worker?worker"
import type { Span } from "./linked-tag-parser"
import type { EmmetCompletion } from "./emmet-completions"

// 排队、取消及释放的取舍见 docs/performance/编辑器与项目资源库优化上下文.md。
type TagResult = { pairs: Span[][]; closingTag?: string; completions?: EmmetCompletion[] }
type EmmetOptions = { indent: string; newline: string }
const emptyResult: TagResult = { pairs: [] }
type Job = { id: number; owner: symbol; model: number; source: string; offset?: number; emmet?: EmmetOptions; resolve: (result: TagResult) => void }
let worker: Worker | undefined, active: Job | undefined, sequence = 0
let idle: ReturnType<typeof setTimeout> | undefined
const queue: Job[] = []

function pump() {
  clearTimeout(idle)
  if (active) return
  const job = queue.shift()
  // 一次只发送一个任务，才能在发送前合并旧版本，避免浏览器 Worker 自身队列堆积整份源码。
  // 队列排空 15 秒后释放解析器内存；下一次查询懒创建，不常驻每个编辑器一份编译器。
  if (!job) { idle = setTimeout(() => { worker?.terminate(); worker = undefined }, 15_000); return }
  active = job
  worker ??= new TagWorker()
  worker.onmessage = ({ data }: MessageEvent<TagResult & { id: number }>) => {
    if (active?.id !== data.id) return
    active.resolve(data); active = undefined; pump()
  }
  worker.onerror = () => {
    worker?.terminate(); worker = undefined
    active?.resolve(emptyResult); active = undefined
    queue.splice(0).forEach(item => item.resolve(emptyResult))
  }
  worker.postMessage({ id: job.id, source: job.source, offset: job.offset, emmet: job.emmet })
}

/** 按 owner + model 合并尚未执行的版本；被替换的 Promise 必须返回空结果，否则调用方会永久等待。 */
function requestTags(owner: symbol, model: number, source: string, offset?: number, emmet?: EmmetOptions): Promise<TagResult> {
  if (source.length > 2_000_000) return Promise.resolve(emptyResult)
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].owner === owner && queue[i].model === model) queue.splice(i, 1)[0].resolve(emptyResult)
  }
  return new Promise(resolve => {
    queue.push({ id: ++sequence, owner, model, source, offset, emmet, resolve })
    while (queue.length > 16) queue.shift()!.resolve(emptyResult)
    try { pump() } catch { active?.resolve(emptyResult); active = undefined }
  })
}

export function requestLinkedTags(owner: symbol, model: number, source: string): Promise<Span[][]> {
  return requestTags(owner, model, source).then(result => result.pairs)
}

export function requestAutoClosingTag(owner: symbol, model: number, source: string, offset: number): Promise<string | undefined> {
  return requestTags(owner, model, source, offset).then(result => result.closingTag)
}

export function requestEmmetCompletions(owner: symbol, model: number, source: string, offset: number, options: EmmetOptions): Promise<EmmetCompletion[]> {
  return requestTags(owner, model, source, offset, options).then(result => result.completions ?? [])
}

export function releaseLinkedTags(owner: symbol) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].owner === owner) queue.splice(i, 1)[0].resolve(emptyResult)
  // provider 销毁时才终止其正在执行的解析；其他 owner 的排队任务交给新 Worker 继续执行。
  if (active?.owner === owner) { active.resolve(emptyResult); active = undefined; worker?.terminate(); worker = undefined; pump() }
  if (!active && !queue.length) { clearTimeout(idle); worker?.terminate(); worker = undefined }
}
