import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getBrowserDefaultZoom, setBrowserDefaultZoom } from '@/pages/browser/default-zoom'
import { newTab } from '@/pages/browser/components/index-shared'
import { useBrowserWindows } from '@/pages/browser/use-browser-windows'
afterEach(() => { cleanup(); setBrowserDefaultZoom(1); vi.unstubAllGlobals() })
it('uses 100% by default and applies 80% to normal and private new tabs', async () => {
  vi.stubGlobal('electronAPI', { createBrowserPrivateSession: async () => 'private', closeBrowserPrivateSession: async () => {} })
  expect(getBrowserDefaultZoom()).toBe(1)
  setBrowserDefaultZoom(0.8)
  const tab = { ...newTab(), url: 'https://example.com' }
  expect(tab.zoom).toBe(0.8)
  const { result } = renderHook(() => useBrowserWindows({ tabs: [tab], activeId: tab.id }))
  await act(() => result.current.enterIncognito())
  expect(result.current.tabs[0].zoom).toBe(0.8)
  expect(newTab().zoom).toBe(0.8)
  act(() => setBrowserDefaultZoom(0.9))
  expect(result.current.allTabs.every(tab => tab.zoom === 0.9)).toBe(true)
  await act(() => result.current.closeIncognito())
})
it('updates default-sized tabs while retaining a manually adjusted page', () => {
  const tab = { ...newTab(), url: 'https://manual.example', zoom: 1.25 }
  const ordinary = { ...newTab(), url: 'https://search.example' }
  const { result } = renderHook(() => useBrowserWindows({ tabs: [tab, ordinary], activeId: tab.id }))
  act(() => setBrowserDefaultZoom(0.8))
  expect(result.current.tabs.find(item => item.id === tab.id)?.zoom).toBe(1.25)
  expect(result.current.tabs.find(item => item.id === ordinary.id)?.zoom).toBe(0.8)
})
