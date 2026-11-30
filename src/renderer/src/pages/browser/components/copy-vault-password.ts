import { toast } from 'sonner'
import { showCopyFeedback } from '@/lib/copy-feedback'

/** Copy in main so the clipboard watcher never captures the plaintext password. */
export async function copyVaultPassword(id: string, button?: HTMLButtonElement, onCopied?: () => void) {
  try {
    await window.electronAPI.vaultRequest('copy', { id })
    onCopied?.()
    if (button) showCopyFeedback(button)
    return true
  } catch {
    toast.error('复制密码失败')
    return false
  }
}
