import type { DatabaseSyncStatus } from '@vessel/type/database-sync'
const LOCAL_ENTRY = 'vessel:local-entry'

/** Local use lasts for this window session; an unauthenticated fresh launch starts at login. */
export function enterLocalSession() { sessionStorage.setItem(LOCAL_ENTRY, 'true') }
export function resolveStartupEntry(status?: DatabaseSyncStatus) {
  const url = new URL(window.location.href)
  const authenticated = !!status?.user && status.source === 'remote'
  if (authenticated) {
    if (/^#\/login(?:[/?]|$)/.test(url.hash)) url.hash = '#/'
    url.searchParams.set('dataDomain', url.searchParams.get('dataDomain') ?? 'authenticated')
  } else if (sessionStorage.getItem(LOCAL_ENTRY) !== 'true' && !/^#\/login(?:[/?]|$)/.test(url.hash)) {
    url.hash = '#/login'
  }
  window.history.replaceState(window.history.state, '', url.href)
}
