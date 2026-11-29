import type { DatabaseSyncConfig } from '@vessel/type/database-sync'
import { existsSync, readFileSync } from 'node:fs'
import { validateDatabaseSyncConfig } from '../sync/database-sync/config'

export interface SystemDomainSource {
  config: DatabaseSyncConfig
  /** Name or id of a saved SSH connection used to reach the database; the URL host/port are then resolved on the SSH server. */
  ssh?: string
}

const INVALID = '系统域数据库连接配置无效，请检查连接地址并启用 SSL'

/**
 * Runtime-only configuration. Never embed database owner credentials in a distribution.
 * The file is either one PostgreSQL URL, or JSON `{ "url": "...", "ssh": "<saved SSH connection>" }`.
 * With `ssh`, traffic is already encrypted by the tunnel, so `sslmode` may be `disable` (default) or `require`.
 */
export function loadSystemDomain(file: string, connection = process.env.VESSEL_SYSTEM_DATABASE_URL, ssh = process.env.VESSEL_SYSTEM_DATABASE_SSH): SystemDomainSource | undefined {
  let value = connection?.trim() || ''
  let tunnel = ssh?.trim() || ''
  if (!value && existsSync(file)) {
    const text = readFileSync(file, 'utf8').trim()
    if (text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text) as { url?: unknown; ssh?: unknown }
        value = typeof parsed.url === 'string' ? parsed.url.trim() : ''
        tunnel = tunnel || (typeof parsed.ssh === 'string' ? parsed.ssh.trim() : '')
        if (!value) throw new Error()
      } catch {
        throw new Error(INVALID)
      }
    } else value = text
  }
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (!['postgresql:', 'postgres:'].includes(url.protocol)) throw new Error()
    const mode = url.searchParams.get('sslmode') ?? ''
    // A tunneled connection reaches 127.0.0.1, so a certificate can never match; SSH provides authentication and encryption instead.
    if (tunnel ? !['', 'disable', 'require'].includes(mode) : !['require', 'verify-full'].includes(mode)) throw new Error()
    const config = validateDatabaseSyncConfig({
      type: 'postgresql', host: url.hostname, port: Number(url.port || 5432),
      database: decodeURIComponent(url.pathname.slice(1)), username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password), sslmode: tunnel ? (mode === 'require' ? 'require' : 'disable') : 'verify-full', connectTimeout: 30
    })
    return { config, ssh: tunnel || undefined }
  } catch {
    throw new Error(tunnel ? '系统域数据库连接配置无效，请检查连接地址（SSH 隧道下 sslmode 只能是 disable 或 require）' : INVALID)
  }
}

/** URL-only form kept for callers that never use a tunnel. */
export function loadSystemDomainDatabase(file: string, connection = process.env.VESSEL_SYSTEM_DATABASE_URL): DatabaseSyncConfig | undefined {
  return loadSystemDomain(file, connection, '')?.config
}
