import { afterEach, expect, it } from 'vitest'
import { enterLocalSession, resolveStartupEntry } from '@/router/startup-entry'
const original = window.location.href
afterEach(() => { sessionStorage.clear(); window.history.replaceState(null, '', original) })
it('starts unauthenticated launches at login even with a saved explicit route', () => {
  window.history.replaceState(null, '', '/#/browser')
  resolveStartupEntry({ configured: false, connected: false, source: 'local' })
  expect(window.location.hash).toBe('#/login')
})
it('preserves the user-domain login form', () => {
  window.history.replaceState(null, '', '/#/login/user-domain')
  resolveStartupEntry()
  expect(window.location.hash).toBe('#/login/user-domain')
})
it('skips login for an authenticated session', () => {
  window.history.replaceState(null, '', '/#/login')
  resolveStartupEntry({ configured: true, connected: true, source: 'remote', user: { id: '1', name: 'alice' } })
  expect(window.location.hash).toBe('#/')
  expect(window.location.search).toContain('dataDomain=')
})
it('keeps explicit navigation after choosing local use in this window', () => {
  window.history.replaceState(null, '', '/#/editor')
  enterLocalSession()
  resolveStartupEntry({ configured: false, connected: false, source: 'local' })
  expect(window.location.hash).toBe('#/editor')
})
