// @vitest-environment-options {"url":"https://example.test/login"}
import { expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => void>(), invoke: vi.fn(), send: vi.fn() }))
vi.mock('electron', () => ({ ipcRenderer: { on: (name: string, handler: any) => mock.handlers.set(name, handler), invoke: mock.invoke, send: mock.send } }))
import { bindVaultForms } from '../../src/preload/vault-forms'
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }

it('prefetches and deduplicates requests, filters synchronously and cancels dismissed or invalidated suggestions', async () => {
  document.body.innerHTML = '<form><input autocomplete="username"><input type="password"></form>'
  const [username, password] = [...document.querySelectorAll('input')]
  for (const input of [username, password]) vi.spyOn(input, 'getClientRects').mockReturnValue([{}] as any)
  const listeners = vi.spyOn(window, 'addEventListener')
  const attach = Element.prototype.attachShadow
  let shadow: ShadowRoot | undefined
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    shadow = attach.call(this, init); return shadow
  })
  let resolve!: (value: unknown) => void
  mock.invoke.mockImplementation(() => new Promise(done => { resolve = done }))
  let now = 1000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const form = document.querySelector("form")!
  form.remove() // SPA login forms may mount after DOMContentLoaded.
  bindVaultForms()
  document.dispatchEvent(new Event('DOMContentLoaded'))
  await flush()
  expect(mock.invoke).toHaveBeenCalledExactlyOnceWith('vault:suggest')
  document.body.append(form)
  const input = listeners.mock.calls.find(([type]) => type === 'input')![1] as (event: Event) => void
  const click = listeners.mock.calls.find(([type]) => type === 'click')![1] as (event: Event) => void
  username.focus()
  username.value = 'ad'
  input({ isTrusted: true, target: username } as unknown as Event)
  input({ isTrusted: true, target: username } as unknown as Event)
  await flush()
  expect(mock.invoke).toHaveBeenCalledTimes(1)
  resolve([{ id: 'a', username: 'admin' }, { id: 'b', username: 'liangjun' }])
  await flush()
  expect(shadow?.querySelectorAll('button')).toHaveLength(1)
  expect(shadow?.querySelector('button')?.textContent).toBe('admin')
  username.value = 'liang'
  input({ isTrusted: true, target: username } as unknown as Event)
  // A warmed list renders in the input handler, before any IPC promise can resolve.
  expect(shadow?.querySelector('button')?.textContent).toBe('liangjun')
  expect(mock.invoke).toHaveBeenCalledTimes(1)
  shadow?.querySelector('button')?.click()
  expect(mock.send).not.toHaveBeenCalled() // Synthetic clicks cannot fill passwords.
  password.focus()
  expect(shadow?.querySelectorAll('button')).toHaveLength(2)
  now += 15001
  click({ isTrusted: true, target: password } as unknown as Event)
  await flush()
  expect(mock.invoke).toHaveBeenCalledTimes(2)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  resolve([{ id: 'a', username: 'admin' }])
  await flush()
  expect(shadow?.host.isConnected).toBe(false)
  mock.handlers.get('vault:suggestions-changed')!({})
  click({ isTrusted: true, target: password } as unknown as Event)
  await flush()
  expect(mock.invoke).toHaveBeenCalledTimes(3)
  // Locking or switching accounts while a read is in flight must discard its result.
  mock.handlers.get('vault:suggestions-changed')!({})
  resolve([{ id: 'stale', username: 'old-account' }])
  await flush()
  expect(shadow?.host.isConnected).toBe(false)
  document.body.innerHTML = ''
})
