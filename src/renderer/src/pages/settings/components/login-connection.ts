import type { DatabaseDomain, DatabaseSyncStatus } from '@vessel/type/database-sync'
const pending = new Map<string, Promise<DatabaseSyncStatus>>()
let tail: Promise<unknown> = Promise.resolve()

/** Preconnect while the user types, sharing the same attempt with form submission and StrictMode. */
export function prepareLoginConnection(domain?: DatabaseDomain): Promise<DatabaseSyncStatus> {
  const key = domain ?? 'system'
  const existing = pending.get(key)
  if (existing) return existing
  const operation = tail.catch(() => {}).then(() => window.electronAPI.databaseSync.connect(undefined, domain))
  tail = operation
  pending.set(key, operation)
  void operation.finally(() => { if (pending.get(key) === operation) pending.delete(key) }).catch(() => {})
  return operation
}
