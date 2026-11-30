import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { copy } from '@/pages/debug/components/utility-tools-shared'
import { copyVaultPassword } from '@/pages/browser/components/copy-vault-password'
import { clearCopyFeedback } from '@/lib/copy-feedback'
import { toast } from 'sonner'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() }) })

afterEach(async () => {
  await act(async () => { clearCopyFeedback(document.body); cleanup() })
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('only animates after clipboard success, preserves labels and clears on unmount', async () => {
  let finish!: () => void
  const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  const view = render(<button aria-label="复制 IP" data-title="复制 IP" onClick={event => void copy('203.0.113.1', event.currentTarget)}>复制</button>)
  const button = screen.getByRole('button', { name: '复制 IP' })
  fireEvent.click(button)
  expect(button.dataset.copyFeedback).toBeUndefined()
  await act(async () => { finish() })
  expect(button.dataset.copyFeedback).toBe('true')
  expect(screen.getByRole('tooltip').textContent).toBe('已复制')
  expect(button.getAttribute('aria-label')).toBe('复制 IP')
  await act(async () => { view.unmount() })
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(button.dataset.copyFeedback).toBeUndefined()
  expect(button.getAttribute('data-title')).toBe('复制 IP')
})

it('keeps the password visible on failure and hides it only after main confirms copying', async () => {
  const onCopied = vi.fn()
  const request = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(undefined)
  window.electronAPI = { vaultRequest: request } as any
  const button = document.createElement('button')
  document.body.append(button)
  await act(async () => { expect(await copyVaultPassword('entry', button, onCopied)).toBe(false) })
  expect(onCopied).not.toHaveBeenCalled()
  expect(button.dataset.copyFeedback).toBeUndefined()
  expect(toast.error).toHaveBeenCalledWith('复制密码失败')
  await act(async () => { expect(await copyVaultPassword('entry', button, onCopied)).toBe(true) })
  expect(onCopied).toHaveBeenCalledOnce()
  expect(button.dataset.copyFeedback).toBe('true')
  button.remove()
})

it('reports clipboard failure without success feedback', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
  render(<button onClick={event => void copy('text', event.currentTarget)}>复制</button>)
  const button = screen.getByRole('button')
  await act(async () => { fireEvent.click(button) })
  expect(button.dataset.copyFeedback).toBeUndefined()
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(toast.error).toHaveBeenCalledWith('复制失败，请重试')
})
