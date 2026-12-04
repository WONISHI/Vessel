import TagWorker from "./linked-tag.worker?worker"
import type { Span } from "./linked-tag-parser"

// 排队、取消及释放的取舍见 docs/performance/编辑器与项目资源库优化上下文.md。
type Job = { id: number; owner: symbol; model: number; source: string; resolve: (pairs: Span[][]) => void }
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
  worker.onmessage = ({ data }: MessageEvent<{ id: number; pairs: Span[][] }>) => {
    if (active?.id !== data.id) return
    active.resolve(data.pairs); active = undefined; pump()
  }
  worker.onerror = () => {
    worker?.terminate(); worker = undefined
    active?.resolve([]); active = undefined
    queue.splice(0).forEach(item => item.resolve([]))
  }
  worker.postMessage({ id: job.id, source: job.source })
}

/** 按 owner + model 合并尚未执行的版本；被替换的 Promise 必须 resolve([])，否则调用方会永久等待。 */
export function requestLinkedTags(owner: symbol, model: number, source: string): Promise<Span[][]> {
  if (source.length > 2_000_000) return Promise.resolve([])
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].owner === owner && queue[i].model === model) queue.splice(i, 1)[0].resolve([])
  }
  return new Promise(resolve => {
    queue.push({ id: ++sequence, owner, model, source, resolve })
    while (queue.length > 16) queue.shift()!.resolve([])
    try { pump() } catch { active?.resolve([]); active = undefined }
  })
}

export function releaseLinkedTags(owner: symbol) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].owner === owner) queue.splice(i, 1)[0].resolve([])
  // provider 销毁时才终止其正在执行的解析；其他 owner 的排队任务交给新 Worker 继续执行。
  if (active?.owner === owner) { active.resolve([]); active = undefined; worker?.terminate(); worker = undefined; pump() }
  if (!active && !queue.length) { clearTimeout(idle); worker?.terminate(); worker = undefined }
}
