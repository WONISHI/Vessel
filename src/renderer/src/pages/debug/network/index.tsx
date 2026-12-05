import { copy } from "@/pages/debug/components/utility-tools-shared"
import { connectionError } from '@/pages/debug/connections/error-text'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Globe, Gauge, RefreshCw, Square, Wifi } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { toast } from '@/components/ui/sonner'
import type { NetworkInfo, NetworkProgress, NetworkTestResult } from '@vessel/type/network-test'
import '@/components/styles/tool-page-header.css'
import '@/pages/debug/workbench.css'
import './network.css'
const metric = (value: number | null | undefined, unit: string) => value == null ? '—' : `${value.toFixed(1)} ${unit}`
const phaseName = { latency: '测试连接延迟', download: '测试下载速度', upload: '测试上传速度' }
export default function NetworkTool() {
  const [info, setInfo] = useState<NetworkInfo>()
  const [refreshing, setRefreshing] = useState(false)
  const [target, setTarget] = useState('https://speed.cloudflare.com/__down?bytes=0')
  const [progress, setProgress] = useState<NetworkProgress>()
  const [result, setResult] = useState<NetworkTestResult>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const cancelled = useRef(false)
  const running = useRef<string | undefined>(undefined)
  const alive = useRef(true)
  const infoRevision = useRef(0)
  const refresh = useCallback(async () => {
    const revision = ++infoRevision.current
    setRefreshing(true)
    try {
      const local = await window.electronAPI.networkTest.info(true)
      if (!alive.current || revision !== infoRevision.current) return
      setInfo(local)
      const value = await window.electronAPI.networkTest.info()
      if (alive.current && revision === infoRevision.current) setInfo(value)
    }
    catch (reason) { if (alive.current && revision === infoRevision.current) toast.error('读取网络信息失败', { description: String(reason) }) }
    finally { if (alive.current && revision === infoRevision.current) setRefreshing(false) }
  }, [])
  useEffect(() => {
    alive.current = true
    let current = true
    queueMicrotask(() => { if (current) void refresh() })
    const off = window.electronAPI.networkTest.onProgress(value => { if (running.current === value.id) setProgress(value) })
    return () => { current = false; alive.current = false; infoRevision.current++; off(); if (running.current) void window.electronAPI.networkTest.cancel(running.current).catch(() => {}) }
  }, [refresh])
  const run = async (kind: 'latency' | 'speed') => {
    if (running.current) return
    const id = crypto.randomUUID()
    running.current = id
    cancelled.current = false
    setBusy(true); setError(''); setResult(undefined); setProgress({ id, phase: 'latency', bytes: 0 })
    try { const value = await window.electronAPI.networkTest.run(id, kind, target); if (alive.current && running.current === id) setResult(value) }
    catch (reason) { if (alive.current && running.current === id) setError(cancelled.current ? '测试已取消' : connectionError(reason)) }
    finally { if (running.current === id) { running.current = undefined; if (alive.current) { setBusy(false); setProgress(undefined) } } }
  }
  const cancel = () => {
    if (!running.current) return
    const id = running.current
    cancelled.current = true
    void window.electronAPI.networkTest.cancel(id).catch(reason => toast.error(String(reason)))
  }
  const copyValue = (value?: string) => <span className="network-value"><code>{value || '—'}</code>{value && <button type="button" aria-label={`复制 ${value}`} onClick={(event) => void copy(value, event.currentTarget)}><Copy size={14} /></button>}</span>
  const publicAddress = (family: 4 | 6) => {
    const address = family === 4 ? info?.publicIPv4 : info?.publicIPv6
    const reason = family === 4 ? info?.publicIPv4Error : info?.publicIPv6Error
    return refreshing ? <p>正在查询…</p> : address ? copyValue(address) : <><p className="network-unavailable">未获取到地址</p>{reason && <p className="network-address-note">{reason}</p>}</>
  }
  const localAddresses = (family: 'IPv4' | 'IPv6') => {
    const addresses = info?.interfaces.filter(item => item.family === family) ?? []
    return addresses.length ? <div className="network-address-list">{addresses.map(item => <div className="network-address-row" key={`${item.name}-${item.address}`}><span className="network-interface-name">{item.name}</span>{copyValue(item.address)}</div>)}</div> : <p className="network-unavailable">{info ? '未检测到地址' : '正在读取…'}</p>
  }
  return <div className="dev-tool-page network-test">
    <header className="tool-page-header"><div className="flex min-w-0 flex-1 items-center gap-3"><span className="tool-page-brand"><Wifi /></span><div className="tool-page-heading"><h1>网络测试</h1><p>查看网络出口、连接质量与上传下载速度</p></div></div><Button variant="outline" size="sm" disabled={refreshing} onClick={() => void refresh()}><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />{refreshing ? '查询中…' : '刷新 IP'}</Button></header>
    <ScrollArea className="min-h-0 flex-1"><div className="network-content">
      <section className="network-card"><div className="network-heading"><h2><Globe size={17} />网络信息</h2><Button size="sm" variant="ghost" disabled={!info} onClick={(event) => void copy(JSON.stringify(info, null, 2), event.currentTarget)}><Copy size={14} />复制全部</Button></div>
        <div className="network-info-grid">
          <div><label>公网 IPv4</label>{publicAddress(4)}</div><div><label>公网 IPv6</label>{publicAddress(6)}</div>
          <div><label>本机 IPv4 / 局域网</label>{localAddresses('IPv4')}</div><div><label>本机 IPv6</label>{localAddresses('IPv6')}</div>
          <div><label>主机名</label>{copyValue(info?.hostname)}</div><div><label>DNS 服务器</label>{info?.dns.length ? info.dns.map(address => <div key={address}>{copyValue(address)}</div>) : <p>—</p>}</div>
          <div><label>出口地区 / 测试节点</label><p>{[info?.country, info?.datacenter].filter(Boolean).join(' / ') || '—'}</p></div><div><label>连接协议</label><p>{[info?.protocol, info?.tls].filter(Boolean).join(' · ') || '—'}</p></div>
        </div>
        {info?.publicError && <p role="alert" className="network-error">测试节点出口信息查询失败：{info.publicError}。可点击“刷新 IP”重试。</p>}
        <p className="network-note">公网 IP 通过 ipify 查询，测试节点与协议来自 Cloudflare；均使用 Vessel 浏览器的网络设置，开启代理后可能显示代理出口。本机地址和 DNS 来自系统，包含局域网、虚拟网卡及 IPv6 链路本地地址。未获取到公网 IPv6 时，当前线路或代理可能不支持 IPv6，也可能是查询服务暂时不可用。</p>
      </section>
      <section className="network-card"><div className="network-heading"><h2><Gauge size={17} />网络质量与网速</h2>{busy && <Button size="sm" variant="outline" onClick={cancel}><Square size={13} />取消测试</Button>}</div>
        <form className="network-target" onSubmit={event => { event.preventDefault(); void run('latency') }}><Input aria-label="延迟测试地址" value={target} onChange={event => setTarget(event.target.value)} placeholder="输入域名或 HTTP/HTTPS 地址" disabled={busy} /><Button type="submit" variant="outline" disabled={busy || !target.trim()}>测试延迟</Button><Button type="button" disabled={busy} onClick={() => void run('speed')}>开始测速</Button></form>
        <p className="network-note">延迟为 5 次 HTTP 请求的响应耗时，抖动为相邻样本差值。测速连接 Cloudflare，最多使用约 24 MiB 流量；结果取决于当前线路与节点。</p>
        <div className="network-metrics"><div><label>下载速度</label><strong>{progress?.phase === 'download' ? metric(progress.mbps, 'Mbps') : metric(result?.downloadMbps, 'Mbps')}</strong></div><div><label>上传速度</label><strong>{metric(result?.uploadMbps, 'Mbps')}</strong></div><div><label>平均延迟</label><strong>{metric(result?.latencyMs, 'ms')}</strong></div><div><label>抖动</label><strong>{metric(result?.jitterMs, 'ms')}</strong></div></div>
        {busy && progress && <p role="status" className="network-progress"><span className="network-pulse" />{phaseName[progress.phase]}…{progress.bytes > 0 && ` 已下载 ${(progress.bytes / 1048576).toFixed(1)} MiB`}</p>}
        {error && <p className="network-error" role="alert">{error}</p>}
        {result && <p className="network-note">完成于 {new Date(result.at).toLocaleTimeString()} · 请求成功 {result.samples - result.failed}/{result.samples} · 传输 {(result.bytes / 1048576).toFixed(1)} MiB{result.latencyMs === null ? ' · 目标没有成功响应，请检查地址或网络。' : ''}</p>}
      </section>
      <section className="network-card"><div className="network-heading"><h2><Wifi size={17} />本机网卡</h2></div><div className="network-interface-list">{info?.interfaces.map((item, i) => <div className="network-interface" key={`${item.name}-${item.address}-${i}`}><div><strong>{item.name}</strong><span>{item.family} · {item.cidr || item.netmask}</span></div>{copyValue(item.address)}</div>)}{info && !info.interfaces.length && <p className="network-note">未检测到活动网卡地址</p>}</div></section>
    </div></ScrollArea>
  </div>
}
