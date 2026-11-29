import { toast } from '@/components/ui/sonner'

export function showDatabaseSyncError(reason: unknown, configureSsh?: (name: string) => void) {
  const detail = reason instanceof Error ? reason.message : String(reason)
  const message = detail.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^(?:Error:\s*)+/, '').trim()
  const missing = message.match(/系统域使用的 SSH 连接“([^”]+)”不存在/)
  if (missing && configureSsh) {
    toast.error(message, { action: { label: '配置 SSH', onClick: () => configureSsh(missing[1]) } })
    return
  }
  toast.error(message || '数据库操作失败，请重试')
}
