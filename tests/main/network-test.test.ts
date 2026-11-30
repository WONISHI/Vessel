import { expect, it, vi } from 'vitest'
import { normalizeTestTarget, readNetworkInfo, runNetworkTest } from '@main/modules/network-test-service'
it('accepts HTTP targets while rejecting other schemes and embedded credentials', () => {
  expect(normalizeTestTarget('example.com')).toBe('https://example.com/')
  expect(() => normalizeTestTarget('file:///tmp/secret')).toThrow('HTTP/HTTPS')
  expect(() => normalizeTestTarget('https://user:password@example.com')).toThrow('HTTP/HTTPS')
})
it('returns public IP metadata and retains local information when the provider fails', async () => {
  const result = await readNetworkInfo(async () => new Response('ip=203.0.113.1\nloc=SG\ncolo=SIN\nhttp=http/2\ntls=TLSv1.3\n'), new AbortController().signal)
  expect(result).toMatchObject({ publicIP: '203.0.113.1', country: 'SG', datacenter: 'SIN' })
  const offline = await readNetworkInfo(async () => { throw new Error('offline') }, new AbortController().signal)
  expect(offline.hostname).toBeTruthy()
  expect(offline.interfaces).toBeInstanceOf(Array)
  expect(offline.publicError).toBe('offline')
})
it('measures HTTP latency and reports failed requests without claiming ICMP packet loss', async () => {
  let time = 0, requests = 0
  const result = await runNetworkTest(async () => ++requests === 3 ? new Response('error', { status: 500 }) : new Response('ok'), 'test', 'latency', 'example.com', new AbortController().signal, () => {}, () => time += 10)
  expect(result).toMatchObject({ latencyMs: 10, jitterMs: 0, failed: 1, samples: 5, bytes: 0 })
})
it('uses bounded download/upload payloads and emits progress for all phases', async () => {
  let time = 0
  const phases: string[] = []
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { expect((init.body as Uint8Array).byteLength).toBe(4 * 1024 * 1024); return new Response(null, { status: 204 }) }
    const bytes = Number(new URL(url).searchParams.get('bytes') || 0)
    return new Response(new Uint8Array(bytes))
  })
  const result = await runNetworkTest(fetcher, 'speed', 'speed', undefined, new AbortController().signal, value => phases.push(value.phase), () => time += 10)
  expect(result.bytes).toBe(24 * 1024 * 1024)
  expect(result.downloadMbps).toBeGreaterThan(0)
  expect(result.uploadMbps).toBeGreaterThan(0)
  expect(new Set(phases)).toEqual(new Set(['latency', 'download', 'upload']))
})
it('does not report a speed from truncated responses and honours cancellation', async () => {
  await expect(runNetworkTest(async () => new Response('short'), 'speed', 'speed', undefined, new AbortController().signal, () => {})).rejects.toThrow('完整下载')
  const abort = new AbortController(); abort.abort()
  const fetcher = vi.fn()
  await expect(runNetworkTest(fetcher, 'cancelled', 'latency', undefined, abort.signal, () => {})).rejects.toThrow()
  expect(fetcher).not.toHaveBeenCalled()
})
