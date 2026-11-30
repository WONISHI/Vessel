import { app, powerMonitor, session, webContents, type Session } from 'electron'
import { opendir, lstat } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { join } from 'node:path'
export const HTTP_CACHE_BUDGET = 128 * 1024 * 1024
export const CODE_CACHE_BUDGET = 64 * 1024 * 1024
export const CACHE_CHECK_INTERVAL = 15 * 60_000
export const CACHE_IDLE_SECONDS = 60
export const CACHE_POLL_INTERVAL = 60_000

/** Stream directory entries and yield between small batches instead of building a recursive file list. */
export async function codeCacheExceedsBudget(directory: string, shouldContinue: () => boolean, budget = CODE_CACHE_BUDGET): Promise<boolean> {
  let remaining = budget, visited = 0, sliceStarted = performance.now()
  async function scan(path: string): Promise<void> {
    if (!shouldContinue() || remaining < 0) return
    const entries = await opendir(path).catch(() => undefined)
    if (!entries) return
    for await (const entry of entries) {
      if (!shouldContinue() || remaining < 0) break
      if (++visited % 64 === 0 || performance.now() - sliceStarted > 10) {
        await pause(20, undefined, { ref: false })
        sliceStarted = performance.now()
        if (!shouldContinue()) break
      }
      const child = join(path, entry.name)
      if (entry.isDirectory()) await scan(child)
      else if (entry.isFile()) remaining -= (await lstat(child).catch(() => ({ size: 0 }))).size
    }
  }
  await scan(directory)
  return shouldContinue() && remaining < 0
}

/** Recheck idle/quit state before every destructive cache step; active users never wait for this job. */
export async function trimSessionCaches(
  target: Pick<Session, 'storagePath' | 'getCacheSize' | 'clearCache' | 'clearCodeCaches'>,
  codeCacheTooLarge?: (path: string) => Promise<boolean>,
  shouldContinue = () => true
) {
  if (!target.storagePath || !shouldContinue()) return
  const bytes = await target.getCacheSize()
  if (!shouldContinue()) return
  if (bytes > HTTP_CACHE_BUDGET) await target.clearCache()
  if (!shouldContinue()) return
  const directory = join(target.storagePath, 'Code Cache')
  const oversized = codeCacheTooLarge ? await codeCacheTooLarge(directory) : await codeCacheExceedsBudget(directory, shouldContinue)
  if (shouldContinue() && oversized) await target.clearCodeCaches({})
}

/** Idle maintenance only. Shutdown cancels future work and never waits for filesystem or Chromium cleanup. */
export function installCacheBudgets() {
  app.commandLine.appendSwitch('disk-cache-size', String(HTTP_CACHE_BUDGET))
  let stopped = false, running = false, lastCompleted = -Infinity
  const isIdle = () => !stopped && powerMonitor.getSystemIdleTime() >= CACHE_IDLE_SECONDS
    && !webContents.getAllWebContents().some(contents => !contents.isDestroyed() && contents.isLoading())
  const maintain = async () => {
    if (stopped || running || Date.now() - lastCompleted < CACHE_CHECK_INTERVAL || !isIdle()) return
    running = true
    try {
      const sessions = new Set(webContents.getAllWebContents().filter(contents => !contents.isDestroyed()).map(contents => contents.session))
      sessions.add(session.defaultSession)
      // One session at a time to avoid competing disk scans/clears.
      for (const target of sessions) {
        if (!isIdle()) return
        try { await trimSessionCaches(target, undefined, isIdle) }
        catch (error) { if (!stopped) console.warn('后台缓存维护失败', error) }
      }
      if (isIdle()) lastCompleted = Date.now()
    } finally { running = false }
  }
  let timer: ReturnType<typeof setInterval> | undefined
  app.on('before-quit', () => {
    stopped = true
    if (timer) clearInterval(timer)
  })
  void app.whenReady().then(() => {
    if (stopped) return
    // No startup sweep. Polling only starts after the first minute and skips active/loading sessions.
    timer = setInterval(() => { void maintain().catch(error => { if (!stopped) console.warn('后台缓存维护失败', error) }) }, CACHE_POLL_INTERVAL)
    timer.unref()
  })
}
