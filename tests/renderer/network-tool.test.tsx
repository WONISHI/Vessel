import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import NetworkTool from '@/pages/debug/network'
import { getDevToolGroups } from '@/pages/debug/components/index-shared'
vi.mock('@/components/ui/sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() }) })

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('is available without enabling proxy and can copy public IP', async () => {
  expect(getDevToolGroups(false).flatMap(group => group.items).some(item => item.id === 'network')).toBe(true)
  expect(getDevToolGroups(false).flatMap(group => group.items).some(item => item.id === 'proxy')).toBe(false)
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  vi.stubGlobal('electronAPI', { networkTest: { info: async () => ({ hostname: 'client', dns: ['1.1.1.1'], interfaces: [], publicIP: '203.0.113.1' }), onProgress: () => () => {}, cancel: vi.fn() } })
  render(<NetworkTool />)
  await waitFor(() => expect(screen.getByText('203.0.113.1')).toBeTruthy())
  await act(async () => { fireEvent.click(screen.getByLabelText('复制 203.0.113.1')) })
  expect(screen.getByLabelText('复制 203.0.113.1').dataset.copyFeedback).toBe('true')
  expect(writeText).toHaveBeenCalledWith('203.0.113.1')
})
it('prevents simultaneous tests and cancels an in-flight test when closed', async () => {
  let finish!: (value: any) => void
  const run = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const cancel = vi.fn(async () => {})
  const off = vi.fn()
  vi.stubGlobal('electronAPI', { networkTest: { info: async () => ({ hostname: 'client', dns: [], interfaces: [] }), onProgress: () => off, run, cancel } })
  const view = render(<NetworkTool />)
  await waitFor(() => expect(screen.getByText('client')).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: '开始测速' }))
  expect(run).toHaveBeenCalledOnce()
  expect((screen.getByRole('button', { name: '测试延迟' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '取消测试' }))
  expect(cancel).toHaveBeenCalledWith(run.mock.calls[0][0])
  view.unmount()
  expect(off).toHaveBeenCalledOnce()
  await act(async () => { finish({}); await Promise.resolve() })
})
