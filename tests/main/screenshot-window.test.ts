import { beforeEach, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({ start: vi.fn(async (_image?: Buffer) => {}), fullscreen: vi.fn(async () => {}), error: vi.fn(), permission: vi.fn(() => 'granted'), getSources: vi.fn().mockResolvedValue([]), message: vi.fn().mockResolvedValue({ response: 1 }) }))
vi.mock('@main/screenshot/esearch-full', () => ({ startFullESearchCapture: mock.start, toggleFullESearchPins: vi.fn() }))
vi.mock('@main/screenshot/preview-fullscreen', () => ({ fullscreenPreviewWindow: mock.fullscreen }))
vi.mock('@main/settings/settings', () => ({ generalSettings: () => ({}), settingsEvents: { on: vi.fn() } }))
vi.mock('electron', () => ({ app: {}, desktopCapturer: { getSources: mock.getSources }, dialog: { showErrorBox: mock.error, showMessageBox: mock.message }, globalShortcut: {}, shell: {}, systemPreferences: { getMediaAccessStatus: mock.permission } }))
import { startScreenshot } from '@main/screenshot/screenshot'
beforeEach(() => { mock.start.mockResolvedValue(undefined) })
it('delegates desktop capture to the complete in-process upstream module', async () => {
  await startScreenshot()
  expect(mock.start).toHaveBeenCalledExactlyOnceWith(undefined)
  expect(mock.fullscreen).not.toHaveBeenCalled()
})
it('uses the same full editor for previews and passes the actual PNG without screen capture', async () => {
  const bytes = Buffer.from('preview png')
  const capturePage = vi.fn(async () => ({ toPNG: () => bytes }))
  const source = { capturePage } as unknown as Electron.WebContents
  await startScreenshot(source)
  expect(mock.fullscreen).toHaveBeenCalledWith(source)
  expect(mock.start).toHaveBeenCalledExactlyOnceWith(bytes)
  expect(mock.permission).not.toHaveBeenCalled()
})
it('coalesces repeated starts and reports initialization failures instead of opening the reduced editor', async () => {
  let finish!: () => void
  mock.start.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  const pending = startScreenshot()
  await startScreenshot()
  expect(mock.start).toHaveBeenCalledTimes(1)
  finish(); await pending
  mock.start.mockRejectedValueOnce(new Error('missing runtime'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await startScreenshot()
  expect(mock.error).toHaveBeenCalledWith('截图模块启动失败', 'missing runtime')
})

it.skipIf(process.platform !== 'darwin')('prompts for screen permission before showing a partial capture and allows later approved captures', async () => {
  mock.permission.mockReturnValue('denied')
  try {
    await startScreenshot()
    expect(mock.getSources).toHaveBeenCalledOnce()
    expect(mock.message).toHaveBeenCalledWith(expect.objectContaining({ title: '需要屏幕录制权限' }))
    expect(mock.start).not.toHaveBeenCalled()
    mock.permission.mockReturnValue('granted')
    await startScreenshot()
    expect(mock.start).toHaveBeenCalledExactlyOnceWith(undefined)
  } finally { mock.permission.mockReturnValue('granted') }
})
