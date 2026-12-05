import type { CodeDiagnostic, ProjectDiagnosticsRequest, ProjectDiagnosticsResult, ProjectLanguageRequest, ProjectLanguageResult } from '@vessel/type'
import { isAbsolute, join } from 'node:path'
import { Worker } from 'node:worker_threads'
type JobPayload = { path: string; content: string } | { kind: 'project'; request: ProjectDiagnosticsRequest } | { kind: 'language'; language: ProjectLanguageRequest }
type Job = { id: number; key: string; payload: JobPayload; bytes: number; complete: (results: WorkerResults) => void; reject: (error: Error) => void }
type WorkerResults = { diagnostics?: CodeDiagnostic[]; project?: ProjectDiagnosticsResult; language?: ProjectLanguageResult }
/** Separate whole-project compilation from interactive language requests. */
function createDiagnosticsQueue(idleMs: number) {
  let worker: Worker | undefined
  let sequence = 0
  let active: Job | undefined
  const queue = new Map<string, Job>()
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let idleReleaseAt: number | undefined
  let lastMemory: { heapUsed: number; sampledAt: number } | undefined

  function state() {
    return { running: !!worker, pending: active ? 1 : 0, queued: queue.size, queuedBytes: [...queue.values()].reduce((size, item) => size + item.bytes, 0), idleReleaseAt, ...lastMemory }
  }

  /** Drop the worker's TypeScript heap after inactivity; newer requests recreate it lazily. */
  function dispose() {
    clearTimeout(idleTimer); idleTimer = undefined; idleReleaseAt = undefined
    const previous = worker
    worker = undefined
    void previous?.terminate()
    active?.reject(new Error('代码检查已停止')); active = undefined
    for (const job of queue.values()) job.reject(new Error('代码检查已停止'))
    queue.clear(); lastMemory = undefined
  }

  function pump() {
    if (active) return
    if (!queue.size) {
      if (worker) {
        idleReleaseAt = Date.now() + idleMs
        idleTimer = setTimeout(dispose, idleMs)
        idleTimer.unref()
      }
      return
    }
    clearTimeout(idleTimer); idleTimer = undefined; idleReleaseAt = undefined
    if (!worker) {
      const instance = new Worker(join(__dirname, 'code-diagnostics-worker.js'))
      worker = instance
      instance.on('message', ({ id, error, memory, ...results }) => {
        if (worker !== instance || !active || active.id !== id) return
        const job = active; active = undefined
        if (memory && Number.isFinite(memory.heapUsed)) lastMemory = { heapUsed: memory.heapUsed, sampledAt: Date.now() }
        if (error) job.reject(new Error(error)); else job.complete(results)
        pump()
      })
      instance.on('error', () => { if (worker === instance) dispose() })
      instance.on('exit', () => { if (worker === instance) dispose() })
      instance.unref()
    }
    active = queue.values().next().value!
    queue.delete(active.key)
    try { worker.postMessage({ id: active.id, ...active.payload }) } catch { dispose() }
  }

  function enqueue<T>(key: string, payload: JobPayload, bytes: number, result: (message: WorkerResults) => T | undefined): Promise<T> {
    return new Promise((resolve, reject) => {
      queue.get(key)?.reject(new Error('代码检查已被较新的内容替代'))
      queue.delete(key)
      queue.set(key, { id: ++sequence, key, payload, bytes, reject, complete(message) {
        const value = result(message)
        if (value === undefined) reject(new Error('代码检查未返回结果'))
        else resolve(value)
      } })
      while (queue.size > 8 || state().queuedBytes > 16 * 1024 ** 2) {
        const old = queue.values().next().value!
        queue.delete(old.key); old.reject(new Error('代码检查队列繁忙，请重试'))
      }
      try { pump() } catch { dispose() }
    })
  }
  return { enqueue, state, dispose, releaseIdle: () => {
    // 手动回收时可提前释放 TypeScript 项目堆；不能终止正在查询或排队的用户操作。
    if (!active && !queue.size) dispose()
  }, invalidate: () => worker?.postMessage({ kind: 'invalidate' }) }
}
const interactive = createDiagnosticsQueue(60_000)
const background = createDiagnosticsQueue(15_000)
// 缓存驻留在各 Worker 中，只清主进程状态没有效果；两个队列都需收到失效消息。
export function invalidateCodeDiagnosticConfigurations() { interactive.invalidate(); background.invalidate() }
export function disposeCodeDiagnostics() { interactive.dispose(); background.dispose() }
export function releaseIdleCodeDiagnostics() { interactive.releaseIdle(); background.releaseIdle() }
export function getCodeDiagnosticsState() {
  const workers = [interactive.state(), background.state()]
  const samples = workers.filter(item => item.heapUsed !== undefined)
  const idle = workers.flatMap(item => item.idleReleaseAt === undefined ? [] : [item.idleReleaseAt])
  return {
    running: workers.some(item => item.running),
    pending: workers.reduce((sum, item) => sum + item.pending, 0),
    queued: workers.reduce((sum, item) => sum + item.queued, 0),
    queuedBytes: workers.reduce((sum, item) => sum + item.queuedBytes, 0),
    idleReleaseAt: idle.length ? Math.min(...idle) : undefined,
    heapUsed: samples.length ? samples.reduce((sum, item) => sum + item.heapUsed!, 0) : undefined,
    sampledAt: samples.length ? Math.max(...samples.map(item => item.sampledAt!)) : undefined
  }
}

const absolutePath = (path: unknown): path is string => typeof path === 'string' && isAbsolute(path) && !path.includes('\0')
const sourcePath = (path: unknown): path is string => absolutePath(path) && /\.(?:vue|[cm]?tsx?)$/i.test(path)
const sourceText = (content: unknown): content is string => typeof content === 'string' && content.length <= 5_000_000

/** Coalesce pending versions per file instead of posting every full source into the worker queue. */
export function getCodeDiagnostics(path: unknown, content: unknown): Promise<CodeDiagnostic[]> {
  if (!absolutePath(path) || !/\.[cm]?[jt]sx?$/i.test(path) || !sourceText(content)) return Promise.reject(new Error('代码检查的文件或内容无效'))
  return interactive.enqueue(path, { path, content }, content.length * 2, message => message.diagnostics)
}

function projectRequest(value: unknown) {
  const request = value as ProjectDiagnosticsRequest | undefined
  if (!request || !absolutePath(request.root) || (request.path !== undefined && !sourcePath(request.path)) ||
      !Array.isArray(request.documents) || request.documents.length > 100 ||
      request.documents.some(document => !document || !sourcePath(document.path) || !sourceText(document.content))) {
    throw new Error('项目检查的范围或文档无效')
  }
  const bytes = request.documents.reduce((size, document) => size + document.content.length * 2, 0)
  if (bytes > 16 * 1024 ** 2) throw new Error('项目检查中的未保存内容过多')
  const payload = { root: request.root, path: request.path, documents: request.documents.map(({ path, content }) => ({ path, content })) }
  return { payload, bytes }
}

export async function getProjectDiagnostics(value: unknown): Promise<ProjectDiagnosticsResult> {
  const { payload, bytes } = projectRequest(value)
  return (payload.path ? interactive : background).enqueue(`project:${payload.root}\0${payload.path ?? ''}`, { kind: 'project', request: payload }, bytes, message => message.project)
}

const nonnegativeInteger = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export async function getProjectLanguage(value: unknown): Promise<ProjectLanguageResult> {
  const { payload, bytes } = projectRequest(value)
  if (!payload.path) throw new Error('请选择项目代码文件')
  const request = value as ProjectLanguageRequest
  const common = { ...payload, path: payload.path }
  let language: ProjectLanguageRequest
  switch (request.kind) {
    case 'inlayHints':
    case 'semanticTokens':
      if (!nonnegativeInteger(request.start) || !nonnegativeInteger(request.length) || request.length > 5_000_000) throw new Error('提示范围无效')
      language = { ...common, kind: request.kind, start: request.start, length: request.length }
      break
    case 'definition': case 'hover': case 'signature': case 'prepareRename':
      if (!nonnegativeInteger(request.offset)) throw new Error('代码位置无效')
      language = { ...common, kind: request.kind, offset: request.offset }
      break
    case 'references': case 'rename':
      if (!nonnegativeInteger(request.offset)) throw new Error('代码位置无效')
      if (request.kind === 'references') language = { ...common, kind: request.kind, offset: request.offset, includeDeclaration: request.includeDeclaration === true }
      else {
        if (typeof request.name !== 'string' || !request.name.length || request.name.length > 512) throw new Error('符号名称无效')
        language = { ...common, kind: request.kind, offset: request.offset, name: request.name }
      }
      break
    case 'fixes':
      if (!Array.isArray(request.diagnostics) || request.diagnostics.length > 32 || request.diagnostics.some(item => !item || !nonnegativeInteger(item.start) || !nonnegativeInteger(item.length) || !nonnegativeInteger(item.code))) throw new Error('诊断位置无效')
      language = { ...common, kind: request.kind, diagnostics: request.diagnostics.map(({ start, length, code }) => ({ start, length, code })), tabSize: nonnegativeInteger(request.tabSize) ? Math.max(1, Math.min(16, request.tabSize)) : 2, insertSpaces: request.insertSpaces !== false }
      break
    default: throw new Error('未知的项目语言请求')
  }
  return interactive.enqueue(`language:${payload.root}\0${payload.path}\0${language.kind}`, { kind: 'language', language }, bytes, message => message.language)
}
