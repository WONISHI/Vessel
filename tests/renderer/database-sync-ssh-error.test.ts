import { afterEach, expect, it, vi } from 'vitest'
import { showDatabaseSyncError } from '@/pages/settings/components/database-sync-error'
const { error } = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('@/components/ui/sonner', () => ({ toast: { error } }))
afterEach(() => error.mockClear())
it('offers SSH setup directly from a missing system connection error', () => {
  const configure = vi.fn()
  showDatabaseSyncError(new Error('系统域使用的 SSH 连接“阿里云服务器”不存在，请先在“开发工具 → SSH 连接”中创建'), configure)
  const options = error.mock.calls[0][1]
  expect(options.action.label).toBe('配置 SSH')
  options.action.onClick()
  expect(configure).toHaveBeenCalledWith('阿里云服务器')
})
it('keeps other errors unchanged', () => {
  showDatabaseSyncError(new Error('密码不正确'), vi.fn())
  expect(error).toHaveBeenCalledWith('密码不正确')
})
