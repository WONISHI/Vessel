import { randomFillSync } from 'node:crypto'
import { hostname, networkInterfaces } from 'node:os'
import { getServers } from 'node:dns'
import { isIP } from 'node:net'
import type { NetworkInfo, NetworkProgress, NetworkTestResult } from '@vessel/type/network-test'
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>
const SERVER = 'https://speed.cloudflare.com'
export function normalizeTestTarget(value = SERVER + '/__down?bytes=0') {
  const url = new URL(value.includes('://') ? value : `https://${value}`)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('请输入有效的 HTTP/HTTPS 地址或域名')
  return url.href
}
async function request(fetcher: Fetcher, url: string, signal: AbortSignal, init: RequestInit = {}) {
  const response = await fetcher(url, { ...init, cache: 'no-store', credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) })
  if (!response.ok) { await response.body?.cancel(); throw new Error(`请求失败（HTTP ${response.status}）`) }
  return response
}
async function consume(response: Response, max: number, onBytes?: (bytes: number) => void) {
  if (!response.body) throw new Error('测速服务未返回数据')
  const reader = response.body.getReader()
  let bytes = 0
  try {
    while (true) {
      const item = await reader.read()
      if (item.done) break
      bytes += item.value.byteLength
      if (bytes > max) throw new Error('测速响应超出限制')
      onBytes?.(bytes)
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  return bytes
}
async function readIPResponse(response: Response) {
  if (!response.body) throw new Error('IP 查询未返回数据')
  const chunks: Uint8Array[] = []
  const reader = response.body.getReader()
  let bytes = 0
  try {
    while (true) { const item = await reader.read(); if (item.done) break; bytes += item.value.length; if (bytes > 16384) throw new Error('IP 查询响应过大'); chunks.push(item.value) }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  return Buffer.concat(chunks).toString()
}
export async function readNetworkInfo(fetcher: Fetcher, signal: AbortSignal, localOnly = false): Promise<NetworkInfo> {
  const info: NetworkInfo = { hostname: hostname(), dns: getServers(), interfaces: Object.entries(networkInterfaces()).flatMap(([name, entries]) => (entries || []).filter(entry => !entry.internal).map(entry => ({ name, address: entry.address, family: entry.family, netmask: entry.netmask, cidr: entry.cidr }))) }
  if (localOnly) return info
  const readPublicIP = async (family: 4 | 6) => {
    // Separate family-only endpoints; proxies can still return the wrong family.
    const address = (await readIPResponse(await request(fetcher, family === 4 ? 'https://api.ipify.org' : 'https://api6.ipify.org', signal))).trim()
    if (isIP(address) !== family) throw new Error(`查询未返回有效的 IPv${family} 地址`)
    return address
  }
  const [trace, ipv4, ipv6] = await Promise.allSettled([
    (async () => {
      const text = await readIPResponse(await request(fetcher, SERVER + '/cdn-cgi/trace', signal))
      const fields = Object.fromEntries(text.split('\n').filter(line => line.includes('=')).map(line => { const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1).trim()] }))
      if (!isIP(fields.ip)) throw new Error('IP 查询未返回有效地址')
      return { publicIP: fields.ip, country: fields.loc, datacenter: fields.colo, protocol: fields.http, tls: fields.tls }
    })(),
    readPublicIP(4),
    readPublicIP(6)
  ])
  const message = (error: unknown) => error instanceof Error ? error.message : '公网 IP 查询失败'
  if (trace.status === 'fulfilled') Object.assign(info, trace.value)
  else info.publicError = message(trace.reason)
  if (ipv4.status === 'fulfilled') info.publicIPv4 = ipv4.value
  else if (isIP(info.publicIP || '') === 4) info.publicIPv4 = info.publicIP
  else info.publicIPv4Error = message(ipv4.reason)
  if (ipv6.status === 'fulfilled') info.publicIPv6 = ipv6.value
  else if (isIP(info.publicIP || '') === 6) info.publicIPv6 = info.publicIP
  else info.publicIPv6Error = message(ipv6.reason)
  return info
}
export async function runNetworkTest(fetcher: Fetcher, id: string, kind: 'latency' | 'speed', target: string | undefined, signal: AbortSignal, progress: (value: NetworkProgress) => void, now = () => performance.now()): Promise<NetworkTestResult> {
  const url = normalizeTestTarget(kind === 'speed' ? undefined : target)
  let previousPhase = '', lastUpdate = -Infinity
  const notify = progress
  progress = value => {
    const time = now()
    if (value.phase !== previousPhase || time - lastUpdate >= 120) { previousPhase = value.phase; lastUpdate = time; notify(value) }
  }
  const samples: number[] = []
  let failed = 0
  for (let i = 0; i < 5; i++) {
    signal.throwIfAborted()
    progress({ id, phase: 'latency', bytes: 0 })
    const start = now()
    try { const response = await request(fetcher, url, signal); samples.push(now() - start); await response.body?.cancel() }
    catch { signal.throwIfAborted(); failed++ }
  }
  const result: NetworkTestResult = { latencyMs: samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : null, jitterMs: samples.length > 1 ? samples.slice(1).reduce((sum, value, i) => sum + Math.abs(value - samples[i]), 0) / (samples.length - 1) : null, failed, samples: 5, bytes: 0, at: new Date().toISOString() }
  if (kind === 'latency') return result
  signal.throwIfAborted()
  const downloadBytes = 20 * 1024 * 1024
  const start = now()
  progress({ id, phase: 'download', bytes: 0 })
  const response = await request(fetcher, `${SERVER}/__down?bytes=${downloadBytes}&t=${Date.now()}`, signal)
  const received = await consume(response, downloadBytes, bytes => progress({ id, phase: 'download', bytes, mbps: bytes * 8 / Math.max(now() - start, 1) / 1000 }))
  if (received !== downloadBytes) throw new Error('测速数据未完整下载，请重试')
  result.downloadMbps = received * 8 / Math.max(now() - start, 1) / 1000
  result.bytes = received
  signal.throwIfAborted()
  const upload = randomFillSync(new Uint8Array(4 * 1024 * 1024))
  const uploadStart = now()
  progress({ id, phase: 'upload', bytes: 0 })
  const uploaded = await request(fetcher, SERVER + '/__up', signal, { method: 'POST', body: upload, headers: { 'Content-Type': 'application/octet-stream' } })
  if (uploaded.body) await consume(uploaded, 65536)
  result.uploadMbps = upload.length * 8 / Math.max(now() - uploadStart, 1) / 1000
  result.bytes += upload.length
  return result
}
