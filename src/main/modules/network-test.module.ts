import { ipcMain, session, type Session } from 'electron'
import { attachBrowserSessionProxy, detachBrowserSessionProxy } from '../browser/browser-session-proxy'
import { BaseModule } from './base/index'
import { readNetworkInfo, runNetworkTest } from './network-test-service'
export class NetworkTestModule extends BaseModule {
  private jobs = new Map<number, { id: string; abort: AbortController }>()
  private networkSession?: Session
  protected onActivate() {
    // Browser extensions can intercept or invalidate the browser session's fetch
    // pipeline. Keep diagnostics independent while sharing the exact proxy config.
    const browser = session.fromPartition('vessel-network-test', { cache: false })
    this.networkSession = browser
    const ready = attachBrowserSessionProxy(browser)
    void ready.catch(() => {})
    const fetcher = async (url: string, init?: RequestInit) => {
      await ready
      init?.signal?.throwIfAborted()
      return browser.fetch(url, init)
    }
    ipcMain.handle('network-test:info', (event, localOnly?: boolean) => {
      if (event.senderFrame !== event.sender.mainFrame || localOnly !== undefined && typeof localOnly !== 'boolean') throw new Error('请求来源无效')
      return readNetworkInfo(fetcher, AbortSignal.timeout(15000), localOnly)
    })
    ipcMain.handle('network-test:run', async (event, id: string, kind: 'latency' | 'speed', target?: string) => {
      if (event.senderFrame !== event.sender.mainFrame || typeof id !== 'string' || id.length > 100 || !['latency', 'speed'].includes(kind) || target !== undefined && (typeof target !== 'string' || target.length > 2048)) throw new Error('网络测试参数无效')
      if (this.jobs.has(event.sender.id)) throw new Error('已有测试正在进行，请先取消')
      const abort = new AbortController(), owner = event.sender.id
      const stop = () => abort.abort()
      event.sender.once('destroyed', stop)
      this.jobs.set(owner, { id, abort })
      try { return await runNetworkTest(fetcher, id, kind, target, abort.signal, value => { if (!event.sender.isDestroyed()) event.sender.send('network-test:progress', value) }) }
      finally { this.jobs.delete(owner); event.sender.removeListener('destroyed', stop) }
    })
    ipcMain.handle('network-test:cancel', (event, id: string) => {
      if (event.senderFrame !== event.sender.mainFrame) throw new Error('请求来源无效')
      const job = this.jobs.get(event.sender.id)
      if (job?.id === id) job.abort.abort()
    })
  }
  protected onDispose() {
    if (this.networkSession) {
      detachBrowserSessionProxy(this.networkSession)
      void this.networkSession.closeAllConnections().catch(console.error)
      this.networkSession = undefined
    }
    for (const job of this.jobs.values()) job.abort.abort()
    for (const name of ['info', 'run', 'cancel']) ipcMain.removeHandler(`network-test:${name}`)
  }
}
