import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defaultSettings } from '@vessel/utils'
import { SettingsPage } from '@/pages/settings/components/settings-page'
import { ScreenshotSettings } from '@/pages/settings/components/screenshot-settings'
import { WorkspaceVisible } from '@/components/workspace/components/layout-main/document-cache'

vi.mock('@vessel/react-router', () => ({ useRouter: () => ({}) }))
vi.mock('@/pages/settings/components/shortcuts', () => ({ ShortcutSettings: () => null }))
vi.mock('@/pages/settings/components/sync-diagnostics', () => ({ SyncDiagnosticsPanel: () => null }))
vi.mock('@/pages/settings/components/app-update-settings', () => ({ AppUpdateSettings: () => null }))
vi.mock('@/pages/settings/components/attachment-library-settings', () => ({ AttachmentLibrarySettings: () => null }))
const open = vi.fn(async (_bounds: unknown) => {})
beforeEach(() => {
  open.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = vi.fn(); unobserve = vi.fn() })
  vi.stubGlobal('electronAPI', {
    openScreenshotSettings: open,
    getSettings: async () => defaultSettings,
    getSettingsInfo: async () => ({ version: '1.0', electron: '39', node: '22', deviceName: 'Device' }),
    getBackupStatus: async () => ({ running: false })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('opens screenshot settings in the new navigation category and removes the surface when leaving', async () => {
  render(<SettingsPage />)
  await act(async () => {})
  expect(open).not.toHaveBeenCalled()
  const nav = within(screen.getByRole('navigation', { name: '设置分类' }))
  fireEvent.click(nav.getByRole('button', { name: '截图', exact: true }))
  expect(nav.getByRole('button', { name: '截图', exact: true }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('heading', { name: '截图设置' })).toBeTruthy()
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ x: expect.any(Number), width: expect.any(Number) }))
  expect(screen.getByRole('button', { name: '保存', hidden: true }).closest('[hidden]')).toBeTruthy()
  fireEvent.click(nav.getByRole('button', { name: '通用配置', exact: true }))
  expect(open).toHaveBeenLastCalledWith(null)
  fireEvent.click(nav.getByRole('button', { name: '截图', exact: true }))
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ width: expect.any(Number) }))
})

it('releases the native settings when the cached page is hidden and remounts when shown', async () => {
  const page = render(<WorkspaceVisible.Provider value><ScreenshotSettings /></WorkspaceVisible.Provider>)
  await act(async () => {})
  expect(open).toHaveBeenCalledTimes(1)
  page.rerender(<WorkspaceVisible.Provider value={false}><ScreenshotSettings /></WorkspaceVisible.Provider>)
  expect(open).toHaveBeenLastCalledWith(null)
  page.rerender(<WorkspaceVisible.Provider value><ScreenshotSettings /></WorkspaceVisible.Provider>)
  expect(open).toHaveBeenCalledTimes(3)
  await act(async () => {})
  page.unmount()
  expect(open).toHaveBeenLastCalledWith(null)
})

it('reports load failures inline and retries within the same category', async () => {
  open.mockRejectedValueOnce(new Error('renderer unavailable'))
  render(<ScreenshotSettings />)
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('renderer unavailable'))
  fireEvent.click(screen.getByRole('button', { name: '重新加载' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(open.mock.calls.map(([bounds]) => bounds === null)).toEqual([false, true, false])
})
