import { afterEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>(), fetch: vi.fn(), close: vi.fn(async () => {}), attach: vi.fn(async () => {}), detach: vi.fn(), partition: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: { handle: (name: string, callback: (...args: any[]) => any) => mocks.handlers.set(name, callback), removeHandler: (name: string) => mocks.handlers.delete(name) }, session: { fromPartition: mocks.partition } }))
vi.mock('@main/browser/browser-session-proxy', () => ({ attachBrowserSessionProxy: mocks.attach, detachBrowserSessionProxy: mocks.detach }))
import { NetworkTestModule } from '@main/modules/network-test.module'

afterEach(() => { mocks.handlers.clear(); vi.resetAllMocks() })
it('uses an extension-free session and waits for the browser proxy configuration before sending requests', async () => {
  const browser = { fetch: mocks.fetch, closeAllConnections: mocks.close }
  mocks.partition.mockReturnValue(browser)
  mocks.fetch.mockResolvedValue(new Response('ok'))
  let ready!: () => void
  mocks.attach.mockImplementationOnce(() => new Promise<void>(resolve => { ready = resolve }))
  const module = new NetworkTestModule()
  module.activate()
  try {
    expect(mocks.partition).toHaveBeenCalledWith('vessel-network-test', { cache: false })
    expect(mocks.attach).toHaveBeenCalledWith(browser)
    const sender = { mainFrame: {}, id: 1, once: vi.fn(), removeListener: vi.fn(), isDestroyed: () => false, send: vi.fn() }
    const result = mocks.handlers.get('network-test:run')!({ sender, senderFrame: sender.mainFrame }, 'test', 'latency', 'https://example.com')
    expect(mocks.fetch).not.toHaveBeenCalled()
    ready()
    expect(await result).toMatchObject({ samples: 5, failed: 0 })
    expect(mocks.fetch).toHaveBeenCalledTimes(5)
  } finally { module.dispose() }
  expect(mocks.detach).toHaveBeenCalledWith(browser)
  expect(mocks.close).toHaveBeenCalledOnce()
})
