import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PullDialog } from '@/pages/git/components/pull-dialog'
import { useGitCommitActions } from '@/pages/git/hooks/use-git-commit-actions'
import { toast } from '@/components/ui/sonner'
vi.mock('@/components/ui/sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@vessel/react-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
beforeEach(() => {
 vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
 HTMLElement.prototype.scrollIntoView = vi.fn()
 window.electronAPI = { ...window.electronAPI, git: { ...window.electronAPI?.git, getPushInfo: vi.fn(async () => ({ remotes: [{name:'origin',url:'/remote.git'}], remoteBranches:['origin/main','origin/dev'], branches:[{name:'main',current:true,upstreamRemote:'origin',upstreamBranch:'main'}] })) } }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('selects the upstream by default and only submits after confirmation, then shows progress', async () => {
 let finish!: () => void
 const onPull = vi.fn(() => new Promise<void>((resolve) => { finish = resolve })), onClose = vi.fn()
 render(<PullDialog repoPath="/repo" onPull={onPull} onClose={onClose} />)
 await waitFor(() => expect(screen.getByLabelText('要拉取的远程分支').textContent).toBe('main'))
 expect(onPull).not.toHaveBeenCalled()
 fireEvent.keyDown(screen.getByLabelText('要拉取的远程分支'), {key:'ArrowDown'})
 fireEvent.click(await screen.findByRole('option',{name:'dev'}))
 fireEvent.click(screen.getByLabelText('使用变基代替合并'))
 expect((screen.getByLabelText('立即提交合并的改动') as HTMLButtonElement).disabled).toBe(true)
 fireEvent.click(screen.getByRole('button',{name:'确定'}))
 expect(onPull).toHaveBeenCalledWith({remote:'origin',branch:'dev',options:{commit:true,log:false,noFastForward:false,rebase:true}})
 expect(await screen.findByRole('status')).toHaveProperty('textContent',expect.stringContaining('正在拉取'))
 await act(async () => finish())
 expect(onClose).toHaveBeenCalledOnce()
})
it('opens the request without pulling and passes the confirmed options through the hook', async () => {
 const pull = vi.fn(async () => ({output:''}))
 window.electronAPI.git.pull = pull
 const repo = {repoPath:'/repo',remotePending:{current:false},setLoading:vi.fn(),setRemoteOperation:vi.fn(),refresh:vi.fn(async () => {})}
 const hook = renderHook(() => useGitCommitActions(repo as any, async () => true))
 act(() => hook.result.current.handlePull('origin','dev'))
 expect(hook.result.current.pullRequest).toEqual({repoPath:'/repo',remote:'origin',branch:'dev'})
 expect(pull).not.toHaveBeenCalled()
 const options = {commit:false,log:true,noFastForward:true,rebase:false}
 await act(async () => hook.result.current.submitPull({remote:'origin',branch:'dev',options}))
 expect(pull).toHaveBeenCalledExactlyOnceWith('/repo','origin','dev',options,expect.any(String))
 expect(repo.setRemoteOperation.mock.calls).toEqual([['pull'],[null]])
})
it('cancels without invoking a pull', async () => {
 const onPull = vi.fn(), onClose = vi.fn()
 render(<PullDialog repoPath="/repo" onPull={onPull} onClose={onClose} />)
 await screen.findByText('main',{selector:'strong'})
 fireEvent.click(screen.getByRole('button',{name:'取消'}))
 expect(onClose).toHaveBeenCalledOnce()
 expect(onPull).not.toHaveBeenCalled()
})

it('reports a failed pull through Sonner while keeping the configuration open', async () => {
 const onClose = vi.fn()
 render(<PullDialog repoPath="/repo" onPull={vi.fn().mockRejectedValue(new Error('Local changes would be overwritten'))} onClose={onClose} />)
 await screen.findByText('main', { selector: 'strong' })
 fireEvent.click(screen.getByRole('button', { name: '确定' }))
 await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Local changes would be overwritten')))
 expect(screen.queryByRole('alert')).toBeNull()
 expect(onClose).not.toHaveBeenCalled()
 expect(screen.getByRole('button', { name: '确定' })).toBeTruthy()
})

it('waits for the pull to stop before closing and does not report cancellation as a failure', async () => {
 let reject!: (error: Error) => void
 const onPull = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
 const onCancel = vi.fn(async () => true), onClose = vi.fn()
 render(<PullDialog repoPath="/projects/Vessel" onPull={onPull} onCancel={onCancel} onClose={onClose} />)
 await screen.findByText('main', { selector: 'strong' })
 fireEvent.click(screen.getByRole('button', { name: '确定' }))
 expect(screen.getByLabelText('当前项目').textContent).toBe('项目：Vessel')
 fireEvent.click(screen.getByRole('button', { name: '取消拉取' }))
 await waitFor(() => expect(onCancel).toHaveBeenCalledOnce())
 expect((screen.getByRole('button', { name: '正在取消…' }) as HTMLButtonElement).disabled).toBe(true)
 expect(onClose).not.toHaveBeenCalled()
 fireEvent.keyDown(document, { key: 'Escape' })
 expect(onClose).not.toHaveBeenCalled()
 await act(async () => reject(new Error("Error invoking remote method 'git:pull': Error: 拉取已取消")))
 expect(onClose).toHaveBeenCalledOnce()
 expect(toast.error).not.toHaveBeenCalled()
})

it('allows cancellation to be retried when no operation was stopped', async () => {
 let finish!: () => void
 const onPull = () => new Promise<void>((resolve) => { finish = resolve })
 const onCancel = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('IPC unavailable'))
 render(<PullDialog repoPath="/repo" onPull={onPull} onCancel={onCancel} onClose={vi.fn()} />)
 await screen.findByText('main', { selector: 'strong' })
 fireEvent.click(screen.getByRole('button', { name: '确定' }))
 fireEvent.click(screen.getByRole('button', { name: '取消拉取' }))
 await waitFor(() => expect((screen.getByRole('button', { name: '取消拉取' }) as HTMLButtonElement).disabled).toBe(false))
 fireEvent.click(screen.getByRole('button', { name: '取消拉取' }))
 await waitFor(() => expect(toast.error).toHaveBeenCalledWith('IPC unavailable'))
 expect((screen.getByRole('button', { name: '取消拉取' }) as HTMLButtonElement).disabled).toBe(false)
 await act(async () => finish())
})

it('uses the active project and operation token for cancellation, refreshes state, and releases the lock', async () => {
 let reject!: (error: Error) => void
 const pull = vi.fn(() => new Promise<{ output: string }>((_resolve, fail) => { reject = fail }))
 const cancelPull = vi.fn(async () => { reject(new Error('拉取已取消')); return true })
 window.electronAPI.git = { ...window.electronAPI.git, pull, cancelPull }
 const repo = { repoPath: '/repo', remotePending: { current: false }, setLoading: vi.fn(), setRemoteOperation: vi.fn(), refresh: vi.fn(async () => {}) }
 const hook = renderHook(({ path }) => useGitCommitActions({ ...repo, repoPath: path } as any, async () => true), { initialProps: { path: '/repo' } })
 let outcome!: Promise<unknown>
 act(() => { outcome = hook.result.current.submitPull({ remote: 'origin', branch: 'main', options: { commit: true, log: false, noFastForward: false, rebase: false } }).catch(error => error) })
 const token = pull.mock.calls[0][4]
 hook.rerender({ path: '/another-repo' })
 await act(async () => { await hook.result.current.cancelPull(); await outcome })
 expect(cancelPull).toHaveBeenCalledWith('/repo', token)
 expect(repo.refresh).toHaveBeenCalledOnce()
 expect(toast.info).toHaveBeenCalledWith('拉取已取消')
 expect(toast.success).not.toHaveBeenCalled()
 expect(repo.remotePending.current).toBe(false)
 expect(repo.setLoading).toHaveBeenLastCalledWith(false)
 expect(repo.setRemoteOperation).toHaveBeenLastCalledWith(null)
 expect(await hook.result.current.cancelPull()).toBe(false)
})
