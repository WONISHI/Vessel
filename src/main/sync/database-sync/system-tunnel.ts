import { connectionStore, sshService } from '../../modules/connections/shared'

export type SystemTunnel = () => Promise<{ host: string; port: number }>

/** Lazily opens one SSH tunnel to the database; a failed attempt is retried on the next connect. */
export function createSystemTunnel(target: { host: string; port: number }, connection: string): SystemTunnel {
  let pending: Promise<{ host: string; port: number }> | undefined
  const open = async () => {
    const store = connectionStore()
    const record = store.listSsh().find((item) => item.id === connection || item.name === connection)
    if (!record) throw new Error(`系统域使用的 SSH 连接“${connection}”不存在，请先在“开发工具 → SSH 连接”中创建`)
    const secret = store.secret(record.id)
    if (record.authType === 'password' && secret === undefined) throw new Error('系统域使用的 SSH 连接没有保存密码，请编辑该连接并勾选“保存到系统钥匙串”')
    const tunnel = await sshService().openTunnel(record.id, target.host, target.port, secret)
    return { host: '127.0.0.1', port: tunnel.port }
  }
  return () => (pending ??= open().catch((error) => { pending = undefined; throw error }))
}
