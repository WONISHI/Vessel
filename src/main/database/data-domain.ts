import Database from 'better-sqlite3'
import { AsyncLocalStorage } from 'node:async_hooks'
import { resolve } from 'node:path'
import type { BrowserBookmark } from '@vessel/type'

export type DomainConnections = Map<string, Database.Database>
export type DataReadOptions = { readTables: Record<string, string[]> }
export interface RemoteDataBackend {
  readBookmarks?(): Promise<BrowserBookmark[]>
  writeState?(key: string, value: unknown): Promise<void>
  readState?(key: string): Promise<unknown>
  /** Optional: prefetch what the first screens read right after the domain becomes active. */
  warm?(): Promise<void>
  run<T>(databases: string[], action: () => T | Promise<T>, options?: DataReadOptions): Promise<T>
  close(): Promise<void>
}
const lease = new AsyncLocalStorage<number>()
const context = new AsyncLocalStorage<DomainConnections>()
const connections = new Map<string, Database.Database>()
let backend: RemoteDataBackend | undefined
let switching = false
const pending = new Set<Promise<unknown>>()

/** Synchronous business SQL runs in memory while PostgreSQL owns persistence. */
export function createDomainDatabase(path: string, options?: Database.Options): Database.Database {
  const local = new Database(path, options), key = resolve(path)
  if (!options?.readonly) connections.set(key, local)
  return new Proxy(local, {
    get(target, property) {
      if (property === 'close') return () => { if (connections.get(key) === local) connections.delete(key); if (local.open) local.close() }
      const current = context.getStore()
      const selected = current ? current.get(key) : backend ? undefined : target
      if (!selected) throw new Error('数据域上下文无效，已阻止写入本地数据库')
      const value = Reflect.get(selected, property, selected)
      return typeof value === 'function' ? value.bind(selected) : value
    }
  })
}
export const domainConnection = (path: string): Database.Database | undefined => connections.get(resolve(path))
export function inRemoteMemory<T>(value: DomainConnections, action: () => T): T { return context.run(value, action) }
export function isRemoteDataActive() { return !!backend }
/** Databases that always stay on this machine, whichever data domain is active (large and device-specific). */
export const LOCAL_ONLY_DATABASES: readonly string[] = ['clipboard-history.sqlite']
const isLocalOnly = (names: string[]) => names.length > 0 && names.every(name => LOCAL_ONLY_DATABASES.includes(name))

export function runDataOperation<T>(databases: string[], action: () => T | Promise<T>, options?: DataReadOptions): Promise<T> {
  if (isLocalOnly(databases)) return Promise.resolve().then(() => context.getStore() ? action() : context.run(connections, action))
  if (lease.getStore() !== undefined && lease.getStore() !== revision) return Promise.reject(new Error('数据域已切换，已取消旧请求的数据操作'))
  if (switching || held) return Promise.reject(new Error('正在切换数据域，请稍候'))
  if (context.getStore()) return Promise.resolve().then(action)
  const selected = backend
  const operation = selected ? selected.run(databases.filter(name => !LOCAL_ONLY_DATABASES.includes(name)), action, options) : Promise.resolve().then(action)
  pending.add(operation)
  void operation.finally(() => pending.delete(operation)).catch(() => { })
  return operation
}

/** Read one remote setting directly; participate in the same domain-switch drain barrier. */
export function readDataState<T>(key: string, local: () => T | Promise<T>): Promise<T> {
  if (lease.getStore() !== undefined && lease.getStore() !== revision) return Promise.reject(new Error('数据域已切换，已取消旧请求的数据操作'))
  if (switching || held) return Promise.reject(new Error('正在切换数据域，请稍候'))
  if (context.getStore() || !backend?.readState) return runDataOperation(['vessel.db'], local)
  const operation = backend.readState(key) as Promise<T>
  pending.add(operation)
  void operation.finally(() => pending.delete(operation)).catch(() => { })
  return operation
}
/** Direct remote setting writes still join the domain drain barrier. */
export function writeDataState(key: string, value: unknown, local: () => void | Promise<void>) {
  if (lease.getStore() !== undefined && lease.getStore() !== revision) return Promise.reject(new Error('数据域已切换，已取消旧请求的数据操作'))
  if (switching || held) return Promise.reject(new Error('正在切换数据域，请稍候'))
  if (context.getStore() || !backend?.writeState) return runDataOperation(['vessel.db'], local)
  const operation = backend.writeState(key, value)
  pending.add(operation)
  void operation.finally(() => pending.delete(operation)).catch(() => { })
  return operation
}

/** Narrow remote reads avoid loading unrelated browser history and downloads. */
export function readDomainBookmarks(local: () => BrowserBookmark[]) {
  if (lease.getStore() !== undefined && lease.getStore() !== revision) return Promise.reject(new Error('数据域已切换，已取消旧请求的数据操作'))
  if (switching || held) return Promise.reject(new Error('正在切换数据域，请稍候'))
  if (context.getStore() || !backend?.readBookmarks) return runDataOperation(['browser-history.sqlite'], local)
  const operation = backend.readBookmarks()
  pending.add(operation)
  void operation.finally(() => pending.delete(operation)).catch(() => { })
  return operation
}

/** Drain old-domain work before publishing the new domain; failures never select local. */
export async function switchDataDomain(next?: RemoteDataBackend) {
  if (switching) throw new Error('正在切换数据域，请稍候')
  switching = true
  try {
    await Promise.allSettled([...pending])
    const previous = backend
    backend = next
    if (previous && previous !== next) await previous.close()
  } finally { switching = false }
}

/** Fire-and-forget prefetch of the active remote backend; a failure only means the first reads are not pre-cached. */
export function warmDataDomain() { void backend?.warm?.().catch(() => { }) }

let revision = 0
let held = false
const clients = new Map<number, number>()
const listeners = new Set<() => void>()
export function onDataDomainChanged(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } }
export function notifyDataDomainChanged() { revision++; held = true; for (const listener of listeners) listener() }
export function registerDataClient(id: number) { clients.set(id, revision); held = false }
export function assertDataClient(id?: number) { if (id !== undefined && revision > 0 && clients.get(id) !== revision) throw new Error('数据域已切换，请等待页面重新加载') }
export function dataDomainUnavailable() { return switching || held }
export function localDatabaseLifecycle<T>(action: () => T): T { return context.run(connections, action) }

export function drainDataOperations(): Promise<void> | null {
  return pending.size ? Promise.all([...pending]).then(() => { }) : null
}

/** Bind long-running network work to its original domain without holding a database transaction. */
export function withDataDomainLease<T>(action: () => T): T { return lease.run(revision, action) }
