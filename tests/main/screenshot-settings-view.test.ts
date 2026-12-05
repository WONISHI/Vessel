import { beforeEach, expect, it, vi } from 'vitest'
import { registerScreenshotSettings } from '../../src/main/screenshot/settings-view'

const fixture = vi.hoisted(() => ({ create: vi.fn(), owner: undefined as any }))
vi.mock('../../src/main/screenshot/esearch-full', () => ({ createFullESearchSettingsView: fixture.create }))
vi.mock('electron', () => ({ BrowserWindow: { fromWebContents: () => fixture.owner } }))
function setup() {
  const handlers = new Map<string, (...args: any[]) => any>()
  const events = new Map<string, () => void>()
  const host: any = { mainFrame: {}, isDestroyed: vi.fn(() => false), getZoomFactor: () => 1.5,
    once: (name: string, listener: () => void) => events.set(name, listener),
    ipc: { handle: (name: string, listener: any) => handlers.set(name, listener) } }
  const close = vi.fn()
  const view = { webContents: { isDestroyed: () => close.mock.calls.length > 0, close }, setBounds: vi.fn(), setVisible: vi.fn() }
  fixture.create.mockResolvedValue(view)
  fixture.owner = { isDestroyed: () => false, getContentBounds: () => ({ width: 1000, height: 800 }), contentView: { addChildView: vi.fn(), removeChildView: vi.fn() } }
  registerScreenshotSettings(host)
  const invoke = (bounds: any, frame = host.mainFrame) => handlers.get('open-screenshot-settings')!({ senderFrame: frame }, bounds)
  return { host, view, close, invoke, events }
}
beforeEach(() => vi.clearAllMocks())

it('mounts one settings view, scales and clips its geometry, then disposes it on exit', async () => {
  const { view, close, invoke } = setup()
  await invoke({ x: 100, y: 80, width: 900, height: 700 })
  expect(fixture.owner.contentView.addChildView).toHaveBeenCalledExactlyOnceWith(view)
  expect(view.setBounds).toHaveBeenLastCalledWith({ x: 150, y: 120, width: 850, height: 680 })
  await invoke({ x: 100, y: 80, width: 300, height: 200 })
  expect(fixture.create).toHaveBeenCalledOnce()
  expect(view.setBounds).toHaveBeenLastCalledWith({ x: 150, y: 120, width: 450, height: 300 })
  await invoke(null)
  expect(fixture.owner.contentView.removeChildView).toHaveBeenCalledExactlyOnceWith(view)
  expect(close).toHaveBeenCalledOnce()
})

it('does not attach a view that finishes loading after the category was left', async () => {
  const { invoke, view, close } = setup()
  let resolve!: (value: typeof view) => void
  fixture.create.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const pending = invoke({ x: 10, y: 20, width: 500, height: 400 })
  await invoke(null)
  resolve(view)
  await pending
  expect(fixture.owner.contentView.addChildView).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})

it('shares initialization across resize requests and applies only the latest bounds', async () => {
  const { invoke, view, close } = setup()
  let resolve!: (value: typeof view) => void
  fixture.create.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const first = invoke({ x: 0, y: 0, width: 500, height: 400 })
  const latest = invoke({ x: 10, y: 20, width: 400, height: 300 })
  resolve(view)
  await Promise.all([first, latest])
  expect(fixture.create).toHaveBeenCalledOnce()
  expect(view.setBounds).toHaveBeenCalledExactlyOnceWith({ x: 15, y: 30, width: 600, height: 450 })
  expect(close).not.toHaveBeenCalled()
})

it('rejects foreign frames and invalid bounds before initializing screenshot tools', async () => {
  const { invoke } = setup()
  await expect(invoke(null, {})).rejects.toThrow('来源无效')
  await expect(invoke({ x: 0, y: NaN, width: 10, height: 10 })).rejects.toThrow('区域无效')
  await expect(invoke({ x: 0, y: 0, width: -10, height: 10 })).rejects.toThrow('区域无效')
  expect(fixture.create).not.toHaveBeenCalled()
})

it('closes a pending view if the host is destroyed and permits a retry after load failure', async () => {
  const { invoke, events, host, view, close } = setup()
  fixture.create.mockRejectedValueOnce(new Error('load failed'))
  await expect(invoke({ x: 0, y: 0, width: 500, height: 400 })).rejects.toThrow('load failed')
  let resolve!: (value: typeof view) => void
  fixture.create.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const pending = invoke({ x: 0, y: 0, width: 500, height: 400 })
  host.isDestroyed.mockReturnValue(true)
  events.get('destroyed')!()
  resolve(view)
  await pending
  expect(close).toHaveBeenCalledOnce()
  expect(fixture.owner.contentView.addChildView).not.toHaveBeenCalled()
})
