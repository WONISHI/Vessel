import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import NetworkTool from '@/pages/debug/network'
import { getDevToolGroups } from '@/pages/debug/components/index-shared'
import type { NetworkInfo } from '@vessel/type/network-test'
vi.mock('@/components/ui/sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() }) })

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('is available without enabling proxy and can copy public IP', async () => {
  expect(getDevToolGroups(false).flatMap(group => group.items).some(item => item.id === 'network')).toBe(true)
  expect(getDevToolGroups(false).flatMap(group => group.items).some(item => item.id === 'proxy')).toBe(false)
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  vi.stubGlobal('electronAPI', { networkTest: { info: async () => ({ hostname: 'client', dns: ['1.1.1.1'], interfaces: [], publicIPv4: '203.0.113.1' }), onProgress: () => () => {}, cancel: vi.fn() } })
  render(<NetworkTool />)
  await waitFor(() => expect(screen.getByText('203.0.113.1')).toBeTruthy())
  await act(async () => { fireEvent.click(screen.getByLabelText('复制 203.0.113.1')) })
  expect(screen.getByLabelText('复制 203.0.113.1').dataset.copyFeedback).toBe('true')
  expect(writeText).toHaveBeenCalledWith('203.0.113.1')
})
it('shows both public families and named local addresses in the top network card, even if IPv6 lookup fails', async () => {
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  const interfaces = [{ name: 'en0', family: 'IPv4', address: '192.168.1.10', netmask: '255.255.255.0', cidr: '192.168.1.10/24' }, { name: 'en0', family: 'IPv6', address: 'fe80::1234', netmask: 'ffff:ffff:ffff:ffff::', cidr: 'fe80::1234/64' }]
  const info: NetworkInfo = { hostname: 'client', dns: [], interfaces, publicIPv4: '203.0.113.1', publicIPv6: '2001:db8::1' }
  const read = vi.fn(async () => info)
  vi.stubGlobal('electronAPI', { networkTest: { info: read, onProgress: () => () => {}, cancel: vi.fn() } })
  render(<NetworkTool />)
  const card = within(screen.getByRole('heading', { name: '网络信息' }).closest('section')!)
  await waitFor(() => expect(card.getByText('2001:db8::1')).toBeTruthy())
  expect(card.getByText('公网 IPv4')).toBeTruthy()
  expect(card.getByText('公网 IPv6')).toBeTruthy()
  expect(card.getByText('192.168.1.10')).toBeTruthy()
  expect(card.getByText('fe80::1234')).toBeTruthy()
  await act(async () => { fireEvent.click(card.getByLabelText('复制 2001:db8::1')) })
  expect(writeText).toHaveBeenCalledWith('2001:db8::1')
  read.mockResolvedValue({ ...info, publicIPv6: undefined, publicIPv6Error: 'IPv6 unavailable' })
  fireEvent.click(screen.getByRole('button', { name: '刷新 IP' }))
  await waitFor(() => expect(card.getByText('IPv6 unavailable')).toBeTruthy())
  expect(card.getByText('未获取到地址')).toBeTruthy()
  expect(card.getByText('203.0.113.1')).toBeTruthy()
  expect(card.getByText('fe80::1234')).toBeTruthy()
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
