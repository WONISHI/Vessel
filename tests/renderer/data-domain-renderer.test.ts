import { afterEach, expect, it, vi } from 'vitest'
import { consumeDatabaseSyncSuccess, prepareDataDomainRenderer } from '@/lib/data-domain-renderer'
import { TRANSIT_STATE_KEY } from '../../src/shared/transit-state'
const local = Object.getOwnPropertyDescriptor(window, 'localStorage')!
const session = Object.getOwnPropertyDescriptor(window, 'sessionStorage')!
afterEach(() => { Object.defineProperty(window, 'localStorage', local); Object.defineProperty(window, 'sessionStorage', session); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear() })
it('isolates remote UI caches without modifying persistent local caches', async () => {
  const native = window.localStorage
  native.setItem('app_current_workspace', 'local workspace')
  sessionStorage.setItem('local-tab', 'local tab')
  const ready = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('electronAPI', { databaseSync: { status: async () => ({ source: 'remote' }), ready } })
  await prepareDataDomainRenderer()
  expect(localStorage.getItem('app_current_workspace')).toBeNull()
  expect(sessionStorage.getItem('local-tab')).toBeNull()
  localStorage.setItem('app_current_workspace', 'remote workspace')
  expect(localStorage.getItem('app_current_workspace')).toBe('remote workspace')
  expect(native.getItem('app_current_workspace')).toBe('local workspace')
  expect(ready).toHaveBeenCalledOnce()
})
it('restores the browser tabs from the remote state and saves later changes back to it', async () => {
  vi.useFakeTimers()
  const getAppState = vi.fn(async (key: string) => (key === 'browser-tabs' ? '[{"id":"a"}]' : key === 'browser-active-tab' ? 'a' : null))
  const setAppState = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('electronAPI', { databaseSync: { status: async () => ({ source: 'remote' }), ready: vi.fn().mockResolvedValue(undefined) }, getAppState, setAppState })
  try {
    await prepareDataDomainRenderer()
    expect(localStorage.getItem('browser-tabs')).toBe('[{"id":"a"}]')
    expect(localStorage.getItem('browser-active-tab')).toBe('a')
    expect(setAppState).not.toHaveBeenCalled()
    localStorage.setItem('browser-tabs', '[{"id":"b"}]')
    localStorage.setItem('browser-tabs', '[{"id":"c"}]')
    localStorage.setItem('unrelated-cache', 'x')
    await vi.advanceTimersByTimeAsync(600)
    expect(setAppState).toHaveBeenCalledOnce()
    expect(setAppState).toHaveBeenCalledWith('browser-tabs', '[{"id":"c"}]')
  } finally { vi.useRealTimers() }
})
it('uses original browser storage when logged out', async () => {
  const native = window.localStorage
  native.setItem('app_current_workspace', 'local workspace')
  vi.stubGlobal('electronAPI', { databaseSync: { status: async () => ({ source: 'local' }), ready: vi.fn().mockResolvedValue(undefined) } })
  await prepareDataDomainRenderer()
  expect(window.localStorage).toBe(native)
  expect(localStorage.getItem('app_current_workspace')).toBe('local workspace')
})

it('restores a remote transit list and persists later additions and deletions independently of local data', async () => {
  const native = window.localStorage
  native.setItem(TRANSIT_STATE_KEY, '[{"id":"local","kind":"text","title":"local","content":"local"}]')
  let saved = '[{"id":"remote","kind":"url","title":"Remote","content":"https://example.test/"}]'
  const setAppState = vi.fn(async (_key: string, value: string) => { saved = value })
  vi.stubGlobal('electronAPI', {
    databaseSync: { status: async () => ({ source: 'remote' }), ready: async () => {} },
    getAppState: async (key: string) => key === TRANSIT_STATE_KEY ? saved : null,
    setAppState
  })
  await prepareDataDomainRenderer()
  vi.resetModules()
  const { addTransit, addTransitFile, deleteTransit } = await import('@/components/transit/state')
  addTransit('example note')
  addTransitFile('/files', '/files/example.png', 'example.png')
  await Promise.resolve()
  expect(setAppState).toHaveBeenCalledExactlyOnceWith(TRANSIT_STATE_KEY, saved)
  expect(JSON.parse(saved)).toMatchObject([
    { id: 'remote', kind: 'url' },
    { kind: 'text', content: 'example note' },
    { kind: 'file', root: '/files', content: '/files/example.png' }
  ])
  deleteTransit('remote')
  await Promise.resolve()
  await prepareDataDomainRenderer()
  expect(JSON.parse(localStorage.getItem(TRANSIT_STATE_KEY)!)).toMatchObject([{ kind: 'text' }, { kind: 'file' }])
  expect(native.getItem(TRANSIT_STATE_KEY)).toContain('"id":"local"')
})

it('does not overwrite the transit list when loading its remote state fails', async () => {
  const setAppState = vi.fn()
  vi.stubGlobal('electronAPI', {
    databaseSync: { status: async () => ({ source: 'remote' }), ready: async () => {} },
    getAppState: async (key: string) => {
      if (key === TRANSIT_STATE_KEY) throw new Error('connection failed')
      return null
    },
    setAppState
  })
  await prepareDataDomainRenderer()
  expect(() => localStorage.setItem(TRANSIT_STATE_KEY, '[]')).toThrow('未能读取远程中转站')
  expect(setAppState).not.toHaveBeenCalled()
})

it('consumes the completed-sync notification once while preserving the domain and selected route', () => {
  const previous = window.location.href
  window.history.replaceState({ fixture: true }, '', '?dataDomain=123&databaseSync=success#/editor')
  try {
    expect(consumeDatabaseSyncSuccess()).toBe(true)
    expect(window.location.search).toBe('?dataDomain=123')
    expect(window.location.hash).toBe('#/editor')
    expect(window.history.state).toEqual({ fixture: true })
    expect(consumeDatabaseSyncSuccess()).toBe(false)
  } finally { window.history.replaceState(null, '', previous) }
})
