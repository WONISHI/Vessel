import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import LoginPage from '@/pages/login'
const { replace } = vi.hoisted(() => ({ replace: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@vessel/react-router', () => ({ useRouter: () => ({ replace, push: vi.fn() }) }))
vi.mock('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams()] }))
vi.mock('@/pages/settings/components/database-sync-settings', () => ({ DatabaseSyncSettings: ({ onUseLocal }: { onUseLocal: () => void }) => <button onClick={onUseLocal}>直接使用</button> }))
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.unstubAllGlobals(); replace.mockClear() })
it('opens the saved local workspace without authentication', async () => {
  const getAppState = vi.fn(async () => ({ path: '/local-project', name: 'local' }))
  vi.stubGlobal('electronAPI', { getAppState })
  fireEvent.click(render(<LoginPage />).getByText('直接使用'))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/editor'))
  expect(JSON.parse(localStorage.getItem('app_current_workspace')!)).toEqual({ path: '/local-project', name: 'local' })
  expect(sessionStorage.getItem('vessel:local-entry')).toBe('true')
})
it('opens welcome when no local workspace has been selected', async () => {
  vi.stubGlobal('electronAPI', { getAppState: vi.fn(async () => null) })
  fireEvent.click(render(<LoginPage />).getByText('直接使用'))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/'))
  expect(localStorage.getItem('app_current_workspace')).toBeNull()
})

it('returns to Git after choosing local use when Git was the last page', async () => {
  vi.stubGlobal('electronAPI', { getAppState: vi.fn(async (key: string) => key === 'navigation:last-route' ? '/git' : null) })
  fireEvent.click(render(<LoginPage />).getByText('直接使用'))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/git'))
})
