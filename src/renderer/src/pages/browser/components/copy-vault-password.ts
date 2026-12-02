import { toast } from 'sonner'

/** Copy in main so the clipboard watcher never captures the plaintext password. */
export async function copyVaultPassword(id: string) {
  try {
    await window.electronAPI.vaultRequest('copy', { id })
    return true
  } catch {
    toast.error('复制密码失败')
    return false
  }
}
