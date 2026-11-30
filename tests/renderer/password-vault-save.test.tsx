import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { PasswordVault } from '@/pages/browser/components/password-vault'
const notices = vi.hoisted(() => ({ loading: vi.fn(() => 'saving'), success: vi.fn(), error: vi.fn() }))
vi.mock('@/components/ui/sonner', () => ({ toast: notices }))
vi.mock('@/components/ui/scroll-area', () => ({ ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

it('closes immediately and confirms a slow save without opening the account list or reloading the catalog', async () => {
  let candidate!: (value: { id: string; origin: string; username: string }) => void
  let finish!: () => void
  const saving = new Promise<void>(resolve => { finish = resolve })
  const request = vi.fn((action: string) => action === 'candidate' ? saving : Promise.resolve(action === 'catalog' ? { items: [], requiresUnlock: false } : { initialized: true, unlocked: true, auto: true, source: 'remote' }))
  vi.stubGlobal('electronAPI', { vaultRequest: request, onVaultCandidate: (callback: typeof candidate) => { candidate = callback; return vi.fn() } })
  render(<PasswordVault />)
  await waitFor(() => expect(request).toHaveBeenCalledWith('catalog'))
  act(() => candidate({ id: 'one', origin: 'https://example.test', username: 'alice' }))
  const button = await screen.findByRole('button', { name: '保存 / 更新' })
  // Let the explicit prompt's initial metadata read finish before measuring the save path.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  const reads = request.mock.calls.filter(([action]) => action === 'catalog').length
  fireEvent.click(button)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(notices.loading).toHaveBeenCalledOnce()
  expect(notices.success).not.toHaveBeenCalled()
  await act(async () => { finish(); await saving })
  expect(notices.success).toHaveBeenCalledWith('账号和密码已保存', { id: 'saving' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText('账号和密码设置')).toBeNull()
  expect(request.mock.calls.filter(([action]) => action === 'catalog')).toHaveLength(reads)
})

it('reports a failed background save instead of pretending it succeeded', async () => {
  let candidate!: (value: { id: string; origin: string; username: string }) => void
  const request = vi.fn(async (action: string) => {
    if (action === 'candidate') throw new Error('远程保存失败')
    return action === 'catalog' ? { items: [], requiresUnlock: false } : { initialized: true, unlocked: true, auto: true, source: 'remote' }
  })
  vi.stubGlobal('electronAPI', { vaultRequest: request, onVaultCandidate: (callback: typeof candidate) => { candidate = callback; return vi.fn() } })
  render(<PasswordVault />)
  await waitFor(() => expect(request).toHaveBeenCalledWith('catalog'))
  act(() => candidate({ id: 'two', origin: 'https://example.test', username: 'alice' }))
  fireEvent.click(await screen.findByRole('button', { name: '保存 / 更新' }))
  await waitFor(() => expect(notices.error).toHaveBeenCalledWith('远程保存失败', { id: 'saving' }))
  expect(notices.success).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})
