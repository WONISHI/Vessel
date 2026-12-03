import { expect, it, vi } from 'vitest'
import { normalizeTestTarget, readNetworkInfo, runNetworkTest } from '@main/modules/network-test-service'
it('accepts HTTP targets while rejecting other schemes and embedded credentials', () => {
  expect(normalizeTestTarget('example.com')).toBe('https://example.com/')
  expect(() => normalizeTestTarget('file:///tmp/secret')).toThrow('HTTP/HTTPS')
  expect(() => normalizeTestTarget('https://user:password@example.com')).toThrow('HTTP/HTTPS')
})
it('returns public IP metadata and retains local information when the provider fails', async () => {
  const result = await readNetworkInfo(async url => new Response(url.includes('api6.ipify.org') ? '2001:db8::1\n' : url.includes('api.ipify.org') ? '203.0.113.1\n' : 'ip=203.0.113.1\nloc=SG\ncolo=SIN\nhttp=http/2\ntls=TLSv1.3\n'), new AbortController().signal)
  expect(result).toMatchObject({ publicIP: '203.0.113.1', publicIPv4: '203.0.113.1', publicIPv6: '2001:db8::1', country: 'SG', datacenter: 'SIN' })
  const offline = await readNetworkInfo(async () => { throw new Error('offline') }, new AbortController().signal)
  expect(offline.hostname).toBeTruthy()
  expect(offline.interfaces).toBeInstanceOf(Array)
  expect(offline.publicError).toBe('offline')
  expect(offline.publicIPv4Error).toBe('offline')
  expect(offline.publicIPv6Error).toBe('offline')
})
it('keeps each address family independent and rejects an IPv4 response from the IPv6 endpoint', async () => {
  const result = await readNetworkInfo(async url => {
    if (url.includes('api.ipify.org')) throw new Error('IPv4 provider unavailable')
    return new Response(url.includes('api6.ipify.org') ? '203.0.113.2' : 'ip=203.0.113.1\n')
  }, new AbortController().signal)
  expect(result.publicIPv4).toBe('203.0.113.1')
  expect(result.publicIPv4Error).toBeUndefined()
  expect(result.publicIPv6).toBeUndefined()
  expect(result.publicIPv6Error).toContain('IPv6')
  const v6 = await readNetworkInfo(async url => {
    if (url.includes('ipify.org')) throw new Error('provider unavailable')
    return new Response('ip=2001:db8::2\n')
  }, new AbortController().signal)
  expect(v6.publicIPv6).toBe('2001:db8::2')
  expect(v6.publicIPv4).toBeUndefined()
  expect(v6.publicIPv4Error).toBe('provider unavailable')
})
it('returns local addresses without making external requests and bounds public IP responses', async () => {
  const fetcher = vi.fn()
  const local = await readNetworkInfo(fetcher, new AbortController().signal, true)
  expect(local.interfaces).toBeInstanceOf(Array)
  expect(fetcher).not.toHaveBeenCalled()
  const oversized = await readNetworkInfo(async () => new Response('x'.repeat(16385)), new AbortController().signal)
  expect(oversized.publicIPv4Error).toBe('IP 查询响应过大')
  expect(oversized.publicIPv6Error).toBe('IP 查询响应过大')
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
