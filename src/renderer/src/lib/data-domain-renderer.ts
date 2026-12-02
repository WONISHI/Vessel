import { toast } from 'sonner'
import { TRANSIT_STATE_KEY } from '../../../shared/transit-state'

/**
 * Remote-domain UI caches never reuse this device's persistent local workspace state, so localStorage becomes memory-only there.
 * These keys are the exception: they are mirrored into the remote app state so they survive a restart or reinstall.
 */
const MIRRORED_KEYS = ['browser-tabs', 'browser-active-tab', TRANSIT_STATE_KEY]
class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private transitWriteQueued = false
  private transitReadFailed = false
  private mirror(key: string, value: string | null) {
    if (!MIRRORED_KEYS.includes(key)) return
    if (key === TRANSIT_STATE_KEY) {
      if (this.transitWriteQueued) return
      this.transitWriteQueued = true
      // Batch one import action while starting the database write before a later quit or domain switch.
      queueMicrotask(() => {
        this.transitWriteQueued = false
        void window.electronAPI.setAppState(key, this.getItem(key)).catch(() => toast.error('中转站保存到远程数据库失败'))
      })
      return
    }
    clearTimeout(this.timers.get(key))
    const write = () => { this.timers.delete(key); void window.electronAPI?.setAppState?.(key, value)?.catch(() => {}) }
    this.timers.set(key, setTimeout(write, 500))
    // A pending write must not be lost when the window closes or the data domain reloads.
    window.addEventListener('pagehide', () => { if (this.timers.has(key)) { clearTimeout(this.timers.get(key)); write() } }, { once: true })
  }
  /** Fills mirrored keys from the remote state without echoing them back. */
  seed(key: string, value: string) { this.values.set(key, value) }
  blockTransitWrites() { this.transitReadFailed = true }
  private assertWritable(key: string) {
    if (key === TRANSIT_STATE_KEY && this.transitReadFailed) throw new Error('未能读取远程中转站，请重新打开 Vessel 后重试')
  }
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(String(key)) ?? null }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  removeItem(key: string) { this.assertWritable(key); this.values.delete(String(key)); this.mirror(String(key), null) }
  setItem(key: string, value: string) { this.assertWritable(key); this.values.set(String(key), String(value)); this.mirror(String(key), String(value)) }
}
export async function prepareDataDomainRenderer() {
  const api = window.electronAPI?.databaseSync
  if (!api) return
  const status = await api.status()
  const local = status.source === 'remote' ? new MemoryStorage() : undefined
  if (local) {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: local })
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: new MemoryStorage() })
  }
  await api.ready()
  if (local) {
    const saved = await Promise.all(MIRRORED_KEYS.map(async (key) => {
      try { return await window.electronAPI.getAppState<string>(key) }
      catch {
        if (key === TRANSIT_STATE_KEY) local.blockTransitWrites()
        return null
      }
    }))
    MIRRORED_KEYS.forEach((key, index) => { const value = saved[index]; if (typeof value === 'string') local.seed(key, value) })
  }
  return status
}
export function reloadDataDomainRenderer(destination = "/", synchronized = false) {
  const url = new URL(window.location.href)
  url.hash = `#${destination}`
  url.searchParams.set('dataDomain', String(Date.now()))
  if (synchronized) url.searchParams.set('databaseSync', 'success')
  else url.searchParams.delete('databaseSync')
  window.location.replace(url.href)
}

/** Consume once after the new domain has loaded, so a reload cannot swallow the notification. */
export function consumeDatabaseSyncSuccess(): boolean {
  const url = new URL(window.location.href)
  if (url.searchParams.get('databaseSync') !== 'success') return false
  url.searchParams.delete('databaseSync')
  window.history.replaceState(window.history.state, '', url.href)
  return true
}
