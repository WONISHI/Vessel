import { afterEach, expect, it, vi } from 'vitest'
import { prepareLoginConnection } from '@/pages/settings/components/login-connection'
afterEach(() => vi.unstubAllGlobals())
it('shares a preconnection with login submission instead of opening a second connection', async () => {
  let finish!: (value: unknown) => void
  const connect = vi.fn(() => new Promise(resolve => { finish = resolve }))
  vi.stubGlobal('electronAPI', { databaseSync: { connect } })
  const first = prepareLoginConnection('system')
  const submission = prepareLoginConnection('system')
  expect(submission).toBe(first)
  await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce())
  finish({ connected: true, domain: 'system' })
  expect(await submission).toEqual({ connected: true, domain: 'system' })
})
