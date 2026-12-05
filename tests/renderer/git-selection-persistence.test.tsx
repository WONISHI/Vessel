import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitStatusResult } from '@vessel/type'
import { useGitRepository } from '@/pages/git/hooks/use-git-repository'
import { useGitSelectionState } from '@/pages/git/hooks/use-git-selection-state'
import { captureGitFileOrder, getGitFileSelection, reconcileGitFileSelection, registerGitFileOrder } from '@/pages/git/file-selection-state'
import { useGitFileSelection } from '@/pages/git/hooks/use-git-file-selection'
import { GitUnstagedFiles } from '@/pages/git/components/git-unstaged-files'
import { GitStagedFiles } from '@/pages/git/components/git-staged-files'
import type { GitPageModel } from '@/pages/git/hooks/use-git-page'
import { GIT_CURRENT_REPO_KEY, GIT_REPOSITORIES_KEY } from '@/pages/git/utils'
import { WorkspaceVisible } from '@/components/workspace/components/layout-main/document-cache'
import { createElement } from 'react'
const status: GitStatusResult = { isRepo: true, branch: 'main', upstream: '', ahead: 0, behind: 0, staged: [], unstaged: [{ path: 'first.md', status: 'M' }, { path: 'chosen.md', status: 'M' }], untracked: [], conflicts: [] }
let root = ''
beforeEach(() => {
 root = '/selection-test/' + crypto.randomUUID()
 localStorage.setItem('vessel:git-current-repo', root)
 localStorage.setItem('vessel:git-repositories', JSON.stringify([{ name: 'Selected', path: root }]))
 vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
 window.electronAPI = {
  ...window.electronAPI,
  localState: undefined,
  getAppState: vi.fn(async () => []), setAppState: vi.fn(async () => {}), onFilesChanged: vi.fn(() => vi.fn()), watchStart: vi.fn(async () => 'watch'), watchStop: vi.fn(async () => {}),
  git: {
   isRepo: vi.fn(async () => true), getStatus: vi.fn(async () => status), getBranches: vi.fn(async () => ({local:['main'],remote:[],current:'main'})),
   getLog: vi.fn(async () => []), getStashes: vi.fn(async () => []), getLogCount: vi.fn(async () => 0), getUnpushedCommits: vi.fn(async () => []),
   getRepositorySettings: vi.fn(async () => ({ templateMode: 'none', template: '' })), getDiff: vi.fn(async (_root, path) => ({diff:'diff:'+path})),
   getCommitDetail: vi.fn(async (_root, hash) => ({ hash, files: [], message: hash }))
  }
 } as any
})
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals() })
it.each(['first.md', 'chosen.md'])('keeps historical diff %s mounted when window focus refreshes repository objects', async path => {
 const commits = [{ hash: 'immutable-commit', shortHash: 'immutable', message: 'Commit', refs: [] }]
 vi.mocked(window.electronAPI.git.getLog).mockImplementation(async () => commits.map(commit => ({ ...commit })) as any)
 vi.mocked(window.electronAPI.git.getStatus).mockImplementation(async () => ({ ...status }))
 vi.mocked(window.electronAPI.git.getCommitDetail).mockImplementation(async (_root, hash) => ({ hash, message: hash, files: [
  { path: 'first.md', status: 'M', additions: 1, deletions: 0 },
  { path: 'chosen.md', status: 'M', additions: 1, deletions: 0 }
 ] }) as any)
 const rendered: string[] = []
 const page = renderHook(() => { const repo = useGitRepository(); rendered.push(repo.diffText); return repo })
 await waitFor(() => expect(page.result.current.commits).toHaveLength(1))
 act(() => page.result.current.setActiveTab('history'))
 await waitFor(() => expect(page.result.current.commitDetail?.hash).toBe('immutable-commit'))
 await waitFor(() => expect(page.result.current.diffText).toBe('diff:first.md'))
 if (path === 'chosen.md') act(() => page.result.current.setDiffText('diff:chosen.md'))
 const detail = page.result.current.commitDetail
 const detailCalls = vi.mocked(window.electronAPI.git.getCommitDetail).mock.calls.length
 const diffCalls = vi.mocked(window.electronAPI.git.getDiff).mock.calls.length
 const statusCalls = vi.mocked(window.electronAPI.git.getStatus).mock.calls.length
 rendered.length = 0
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
 await act(async () => { window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(500) })
 expect(vi.mocked(window.electronAPI.git.getStatus).mock.calls.length).toBeGreaterThan(statusCalls)
 expect(page.result.current.diffText).toBe('diff:' + path)
 expect(rendered.every(text => text === 'diff:' + path)).toBe(true)
 expect(page.result.current.commitDetail).toBe(detail)
 expect(window.electronAPI.git.getCommitDetail).toHaveBeenCalledTimes(detailCalls)
 expect(window.electronAPI.git.getDiff).toHaveBeenCalledTimes(diffCalls)
})

function Fixture({ section = 'unstaged', controls = false, query = '' }: { section?: 'staged' | 'unstaged'; controls?: boolean; query?: string }) {
 const repo = useGitRepository(), selection = useGitFileSelection(repo, query)
 const g = { ...repo, ...selection, stagedFileQuery: query, unstagedFileQuery: query } as GitPageModel
 return <>{controls && <button onClick={() => void repo.refresh()}>测试刷新</button>}{section === 'staged' ? <GitStagedFiles g={g} /> : <GitUnstagedFiles g={g} />}</>
}

it.each(['staged', 'unstaged'] as const)('selects the next %s file before following the processed file to another section, and falls back to a predecessor', async section => {
 const files = ['a.md','b.md','c.md','d.md'].map(path => ({ path, status: 'M' }))
 const opposite = section === 'staged' ? 'unstaged' : 'staged'
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({ ...status, staged: [], unstaged: [], [section]: files })
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(page.result.current.status?.[section]).toHaveLength(4))
 act(() => {
  page.result.current.setActiveFileSection(section)
  page.result.current.setSelectedFile(files[1])
  if (section === 'staged') page.result.current.setSelectedStagedPaths(['b.md'])
  else page.result.current.setSelectedUnstagedPaths(['b.md'])
 })
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({ ...status, staged: [], unstaged: [], [section]: [files[0],files[2],files[3]], [opposite]: [files[1]] })
 await act(async () => { await page.result.current.refresh() })
 expect(page.result.current.selectedFile?.path).toBe('c.md')
 expect(page.result.current.activeFileSection).toBe(section)
 const focus = page.result.current.selectionFocus
 expect(focus).toMatchObject({ path: 'c.md', section })
 await waitFor(() => expect(window.electronAPI.git.getDiff).toHaveBeenLastCalledWith(root, 'c.md', section === 'staged'))
 await act(async () => { await page.result.current.refresh() })
 expect(page.result.current.selectionFocus).toBe(focus)
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({ ...status, staged: [], unstaged: [], [section]: [files[0]], [opposite]: [files[1],files[2],files[3]] })
 await act(async () => { await page.result.current.refresh() })
 expect(page.result.current.selectedFile?.path).toBe('a.md')
 expect(page.result.current.activeFileSection).toBe(section)
})

it.each(['staged', 'unstaged'] as const)('shows a two-second green focus indicator on the next %s row without restarting it on refresh', async section => {
 const files = ['a.md','b.md','c.md'].map(path => ({ path, status: 'M' }))
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({ ...status, staged: [], unstaged: [], [section]: files })
 render(<Fixture section={section} controls />)
 fireEvent.click(await screen.findByText('b.md'))
 expect(document.querySelector('[data-git-auto-focus]')).toBeNull()
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({ ...status, staged: [], unstaged: [], [section]: [files[0],files[2]] })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: '测试刷新' })); await Promise.resolve() })
 const next = screen.getByText('c.md').closest<HTMLElement>('[data-git-change-path]')!
 expect(next.hasAttribute('data-git-auto-focus')).toBe(true)
 expect(next.getAttribute('data-git-file-selected')).toBe('true')
 expect(document.activeElement).toBe(next)
 await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: '测试刷新' })); await Promise.resolve() })
 await act(async () => { await vi.advanceTimersByTimeAsync(999) })
 expect(next.hasAttribute('data-git-auto-focus')).toBe(true)
 await act(async () => { await vi.advanceTimersByTimeAsync(1) })
 expect(next.hasAttribute('data-git-auto-focus')).toBe(false)
 expect(next.getAttribute('data-git-file-selected')).toBe('true')
})

it('chooses a surviving successor after multiple removals instead of using the shifted row index', () => {
 const files = ['a','b','c','d','e'].map(path => ({ path, status: 'M' }))
 const page = renderHook(() => useGitSelectionState(root))
 act(() => {
  reconcileGitFileSelection(root, { ...status, unstaged: files })
  page.result.current.setSelectedFile(files[2]); page.result.current.setSelectedUnstagedPaths(['c'])
  reconcileGitFileSelection(root, { ...status, unstaged: [files[1],files[4]] })
 })
 expect(page.result.current.selectedFile?.path).toBe('e')
 act(() => page.result.current.setSelectedFile(files[1]))
 expect(page.result.current.selectionFocus).toBeNull()
})

it.each([false, true])('uses the outgoing filtered/tree display order when choosing the next file (tree=%s)', async tree => {
 localStorage.setItem('git-unstaged-tree-view', String(tree))
 const files = (tree ? ['a/z.ts','b/c.ts','a/a.ts'] : ['hidden-first.ts','selected-match.ts','hidden-middle.ts','next-match.ts']).map(path => ({ path, status: 'M' }))
 const removed = tree ? files[2] : files[1]
 const successor = tree ? files[0] : files[3]
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({ ...status, unstaged: files })
 render(<Fixture controls query={tree ? '' : 'match'} />)
 fireEvent.click(await screen.findByText(tree ? 'a.ts' : removed.path))
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({ ...status, unstaged: files.filter(file => file !== removed) })
 fireEvent.click(screen.getByRole('button', { name: '测试刷新' }))
 await waitFor(() => expect(getGitFileSelection(root).selectedFile?.path).toBe(successor.path))
 expect(document.querySelector('[data-git-auto-focus]')?.getAttribute('data-git-change-path')).toBe(successor.path)
})

it('retains the outgoing visual order even if the DOM updates before selection reconciliation', () => {
 const files = ['z.ts','c.ts','a.ts'].map(path => ({ path, status: 'M' }))
 const page = renderHook(() => useGitSelectionState(root))
 act(() => {
  reconcileGitFileSelection(root, { ...status, unstaged: files })
  page.result.current.setSelectedFile(files[2]); page.result.current.setSelectedUnstagedPaths(['a.ts'])
 })
 let displayed = ['a.ts','z.ts','c.ts']
 const stop = registerGitFileOrder(root, 'unstaged', () => displayed)
 try {
  const outgoing = captureGitFileOrder(root)
  displayed = ['c.ts','z.ts']
  act(() => reconcileGitFileSelection(root, { ...status, unstaged: [files[1],files[0]] }, outgoing))
  expect(page.result.current.selectedFile?.path).toBe('z.ts')
 } finally { stop() }
})
it.each(['history', 'search', 'stash'] as const)('restores the %s view after the Git route remounts', async (tab) => {
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(page.result.current.status).toBe(status))
 act(() => page.result.current.setActiveTab(tab))
 page.unmount()
 const restored = renderHook(() => useGitRepository())
 expect(restored.result.current.activeTab).toBe(tab)
 await waitFor(() => expect(restored.result.current.status).toBe(status))
 expect(restored.result.current.activeTab).toBe(tab)
})

it('restores history scope and commit selection per repository instead of resetting on return', async () => {
 const commits = [0, 1, 2].map(index => ({ hash: `commit-${index}`, shortHash: `c${index}`, message: `Commit ${index}`, refs: [] }))
 vi.mocked(window.electronAPI.git.getLog).mockResolvedValue(commits as any)
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(page.result.current.commits).toHaveLength(3))
 act(() => { page.result.current.setActiveTab('history'); page.result.current.setHistoryScope('current'); page.result.current.setSelectedCommitIndex(2) })
 await waitFor(() => expect(page.result.current.commitDetail?.hash).toBe('commit-2'))
 page.unmount()
 const restored = renderHook(() => useGitRepository())
 expect(restored.result.current.activeTab).toBe('history')
 expect(restored.result.current.historyScope).toBe('current')
 expect(restored.result.current.selectedCommitIndex).toBe(2)
 await waitFor(() => expect(restored.result.current.commitDetail?.hash).toBe('commit-2'))
 act(() => restored.result.current.setRepoPath(root + '/other'))
 expect(restored.result.current.activeTab).toBe('status')
 expect(restored.result.current.selectedCommitIndex).toBe(0)
 act(() => restored.result.current.setActiveTab('search'))
 act(() => restored.result.current.setRepoPath(root))
 expect(restored.result.current.activeTab).toBe('history')
 expect(restored.result.current.historyScope).toBe('current')
 expect(restored.result.current.selectedCommitIndex).toBe(2)
})

it('loads subsequent history pages to restore a selected commit outside the first page', async () => {
 const commits = Array.from({ length: 220 }, (_, index) => ({ hash: `deep-${index}`, shortHash: `d${index}`, message: `Commit ${index}`, refs: [] }))
 vi.mocked(window.electronAPI.git.getLog).mockImplementation(async (_root, count = 150, skip = 0) => commits.slice(skip, skip + count) as any)
 vi.mocked(window.electronAPI.git.getLogCount).mockResolvedValue(220)
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(page.result.current.commits).toHaveLength(150))
 act(() => { page.result.current.setActiveTab('history'); page.result.current.setSelectedCommitIndex(211) })
 await waitFor(() => expect(page.result.current.commitDetail?.hash).toBe('deep-211'))
 page.unmount()
 const restored = renderHook(() => useGitRepository())
 await waitFor(() => expect(restored.result.current.commitDetail?.hash).toBe('deep-211'))
 expect(restored.result.current.selectedCommitIndex).toBe(211)
 expect(window.electronAPI.git.getLog).toHaveBeenCalledWith(root, 150, 150, true)
})
it('animates a repository switch only after its data arrives and leaves ordinary refreshes still', async () => {
 const transition = vi.fn((update: () => unknown) => {
  const done = Promise.resolve().then(update)
  return { updateCallbackDone: done, ready: done, finished: done, skipTransition: vi.fn() }
 })
 Object.defineProperty(document, 'startViewTransition', { configurable: true, value: transition })
 try {
  const page = renderHook(() => useGitRepository())
  await waitFor(() => expect(page.result.current.status).toBe(status))
  expect(transition).not.toHaveBeenCalled()
  let finish!: (value: GitStatusResult) => void
  const next = { ...status, branch: 'next-project' }
  vi.mocked(window.electronAPI.git.getStatus).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  act(() => page.result.current.setRepoPath(root + '/next'))
  await waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(transition).not.toHaveBeenCalled()
  expect(page.result.current.status).toBe(status)
  await act(async () => { finish(next) })
  await waitFor(() => expect(page.result.current.status).toBe(next))
  expect(transition).toHaveBeenCalledTimes(1)
  await act(async () => { await page.result.current.refresh() })
  expect(transition).toHaveBeenCalledTimes(1)
 } finally {
  delete (document as Partial<Document>).startViewTransition
 }
})
it('restores the selected row and its diff after leaving and remounting the Git route', async () => {
 const result = render(<Fixture />)
 fireEvent.click(await screen.findByText('chosen.md'))
 expect(screen.getByText('chosen.md').closest('[data-git-file-selected]')?.getAttribute('data-git-file-selected')).toBe('true')
 result.unmount()
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(page.result.current.status).not.toBeNull())
 expect(page.result.current.selectedFile?.path).toBe('chosen.md')
 expect(page.result.current.selectedUnstagedPaths).toEqual(['chosen.md'])
 await waitFor(() => expect(page.result.current.diffText).toBe('diff:chosen.md'))
 page.unmount()
 render(<Fixture />)
 await screen.findByText('chosen.md')
 const row = screen.getByText('chosen.md').closest<HTMLElement>('[data-git-file-selected]')!
 expect(row.getAttribute('data-git-file-selected')).toBe('true')
 row.scrollIntoView = vi.fn()
 await waitFor(() => expect(row.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' }))
})
it('keeps multi-selection per repository and removes stale paths when files disappear', () => {
 const result = renderHook(({path}) => useGitSelectionState(path), {initialProps:{path:root}})
 act(() => {
  result.result.current.setSelectedFile(status.unstaged[1]); result.result.current.setSelectedUnstagedPaths(['first.md','chosen.md'])
 })
 result.rerender({path:root+'/other'})
 expect(result.result.current.selectedFile).toBeNull()
 act(() => { result.result.current.setSelectedStagedPaths(['other.md']) })
 result.rerender({path:root})
 expect(result.result.current.selectedUnstagedPaths).toEqual(['first.md','chosen.md'])
 act(() => reconcileGitFileSelection(root, {...status,unstaged:[status.unstaged[0]]}))
 expect(result.result.current.selectedUnstagedPaths).toEqual(['first.md'])
 expect(result.result.current.selectedFile?.path).toBe('first.md')
 act(() => reconcileGitFileSelection(root, {...status,unstaged:[]}))
 expect(result.result.current.selectedFile).toBeNull()
 expect(result.result.current.selectedUnstagedPaths).toEqual([])
})
it('retains working-tree selection when the same file is staged too, and follows it when staged', async () => {
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({...status,staged:[status.unstaged[1]]})
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(page.result.current.status).not.toBeNull())
 act(() => {
  page.result.current.setSelectedFile(status.unstaged[1]); page.result.current.setSelectedUnstagedPaths(['chosen.md']); page.result.current.setActiveFileSection('unstaged')
 })
 await waitFor(() => expect(window.electronAPI.git.getDiff).toHaveBeenLastCalledWith(root,'chosen.md',false))
 page.unmount()
 const restored = renderHook(() => useGitRepository())
 await waitFor(() => expect(restored.result.current.diffText).toBe('diff:chosen.md'))
 expect(window.electronAPI.git.getDiff).toHaveBeenLastCalledWith(root,'chosen.md',false)
 act(() => reconcileGitFileSelection(root,{...status,staged:[status.unstaged[1]],unstaged:[]}))
 expect(getGitFileSelection(root).activeFileSection).toBe('staged')
 expect(getGitFileSelection(root).selectedStagedPaths).toEqual(['chosen.md'])
})

it('ignores an old diff response after a different file has been selected', async () => {
 let finish!: (value: {diff:string}) => void
 const old = new Promise<{diff:string}>((resolve) => { finish = resolve })
 vi.mocked(window.electronAPI.git.getDiff).mockImplementation(async (_root, path) => path === 'first.md' ? old : {diff:'current diff'})
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(window.electronAPI.git.getDiff).toHaveBeenCalledWith(root,'first.md',false))
 act(() => { page.result.current.setSelectedFile(status.unstaged[1]); page.result.current.setSelectedUnstagedPaths(['chosen.md']) })
 await waitFor(() => expect(page.result.current.diffText).toBe('current diff'))
 await act(async () => { finish({diff:'stale diff'}); await old })
 expect(page.result.current.diffText).toBe('current diff')
})

it('limits Shift selection and select-all to visible filtered files', async () => {
 const files = [{path:'keep-one.ts',status:'M'}, {path:'hidden.ts',status:'M'}, {path:'keep-two.ts',status:'M'}]
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({...status,unstaged:files})
 const page = renderHook(() => {
  const repo = useGitRepository()
  return {...repo,...useGitFileSelection(repo,'keep')}
 })
 await waitFor(() => expect(page.result.current.status?.unstaged).toHaveLength(3))
 act(() => page.result.current.handleUnstagedItemClick({shiftKey:false} as any,files[0],0))
 act(() => page.result.current.handleUnstagedItemClick({shiftKey:true} as any,files[2],2))
 expect(page.result.current.selectedUnstagedPaths).toEqual(['keep-one.ts','keep-two.ts'])
 act(() => window.dispatchEvent(new KeyboardEvent('keydown',{key:'a',ctrlKey:true,bubbles:true})))
 expect(page.result.current.selectedUnstagedPaths).toEqual(['keep-one.ts','keep-two.ts'])
 page.unmount()
})

it('selects Git tree ranges in visible sorted order and supports keyboard multi-selection', async () => {
 localStorage.setItem('git-unstaged-tree-view', 'true')
 const files = [{path:'a/z.ts',status:'M'},{path:'b/c.ts',status:'M'},{path:'a/a.ts',status:'M'}]
 vi.mocked(window.electronAPI.git.getStatus).mockResolvedValue({...status,unstaged:files} as GitStatusResult)
 render(<Fixture />)
 await screen.findByText('z.ts')
 const row = (name: string) => screen.getByText(name).closest<HTMLElement>('[data-git-change-path]')!
 const selected = () => [...document.querySelectorAll<HTMLElement>('[data-git-file-selected="true"]')].map(row => row.dataset.gitChangePath)
 fireEvent.click(row('a.ts'))
 fireEvent.click(row('z.ts'),{shiftKey:true})
 expect(selected()).toEqual(['a/a.ts','a/z.ts'])
 fireEvent.keyDown(row('z.ts'),{key:'ArrowDown',shiftKey:true})
 expect(selected()).toEqual(['a/a.ts','a/z.ts','b/c.ts'])
 expect(document.activeElement).toBe(row('c.ts'))
 fireEvent.keyDown(row('c.ts'),{key:'ArrowUp',shiftKey:true})
 expect(selected()).toEqual(['a/a.ts','a/z.ts'])
 fireEvent.keyDown(row('z.ts'),{key:'ArrowDown',ctrlKey:true})
 expect(document.activeElement).toBe(row('c.ts'))
 expect(selected()).toEqual(['a/a.ts','a/z.ts'])
 fireEvent.keyDown(row('c.ts'),{key:' ',ctrlKey:true})
 expect(selected()).toEqual(['a/a.ts','a/z.ts','b/c.ts'])
 fireEvent.click(screen.getByRole('button',{name:'收起目录 a'}))
 fireEvent.keyDown(row('c.ts'),{key:'a',metaKey:true})
 expect(selected()).toEqual(['b/c.ts'])
})


it('keeps the explicitly chosen Git repository when the resource project changes, including after remount', async () => {
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(page.result.current.status).not.toBeNull())
 vi.mocked(window.electronAPI.getAppState).mockResolvedValue([{name:'Other',path:'/other'}])
 act(() => {
  localStorage.setItem('resource_current_project', JSON.stringify({name:'Other',path:'/other'}))
  window.dispatchEvent(new Event('vessel:resource-changed'))
 })
 expect(page.result.current.libraryProjects).toEqual([{name:'Selected',path:root}])
 expect(page.result.current.repoPath).toBe(root)
 expect(localStorage.getItem('vessel:git-current-repo')).toBe(root)
 page.unmount()
 const restored = renderHook(() => useGitRepository())
 expect(restored.result.current.repoPath).toBe(root)
 act(() => { restored.result.current.setRepoPath('/explicit-git') })
 await waitFor(() => expect(localStorage.getItem('vessel:git-current-repo')).toBe('/explicit-git'))
 expect(restored.result.current.libraryProjects).toContainEqual({name:'explicit-git',path:'/explicit-git'})
 expect(JSON.parse(localStorage.getItem('resource_current_project')!).path).toBe('/other')
})

it('starts without default repositories and remembers only directories explicitly added in Git', async () => {
 localStorage.removeItem('vessel:git-repositories')
 localStorage.setItem('resource_current_project', JSON.stringify({path:'/resource-default'}))
 localStorage.setItem('app_current_workspace', JSON.stringify({path:'/workspace-default'}))
 localStorage.setItem('vessel:library-meta', JSON.stringify({pins:[{path:'/pinned-default'}]}))
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(window.electronAPI.setAppState).toHaveBeenCalledWith('vessel:git-repositories', []))
 expect(page.result.current.repoPath).toBe('')
 expect(page.result.current.libraryProjects).toEqual([])
 act(() => { page.result.current.setRepoPath('/manual/repo') })
 await waitFor(() => expect(window.electronAPI.setAppState).toHaveBeenCalledWith('vessel:git-repositories', [{name:'repo',path:'/manual/repo'}]))
 page.unmount()
 const restored = renderHook(() => useGitRepository())
 expect(restored.result.current.repoPath).toBe('/manual/repo')
 expect(restored.result.current.libraryProjects).toEqual([{name:'repo',path:'/manual/repo'}])
 act(() => { restored.result.current.setRepoPath('/manual/repo') })
 expect(restored.result.current.libraryProjects).toHaveLength(1)
})

it('restores the last selected repository after restart even before the database list arrives', async () => {
 const another = { name: 'Another', path: root + '/another' }
 const state = new Map<string, unknown>([[GIT_REPOSITORIES_KEY, [{ name: 'Selected', path: root }, another]]])
 const set = vi.fn(async (key: string, value: unknown) => { state.set(key, value) })
 window.electronAPI.localState = { get: async <T,>(key: string) => (state.get(key) as T) ?? null, set }
 vi.mocked(window.electronAPI.getAppState).mockImplementation(() => new Promise(() => {}))
 const page = renderHook(() => useGitRepository())
 await waitFor(() => expect(set).toHaveBeenCalledWith(GIT_CURRENT_REPO_KEY, root))
 act(() => page.result.current.setRepoPath(another.path))
 expect(set).toHaveBeenLastCalledWith(GIT_CURRENT_REPO_KEY, another.path)
 page.unmount()
 localStorage.clear()
 const restored = renderHook(() => useGitRepository())
 await waitFor(() => expect(restored.result.current.repoPath).toBe(another.path))
 expect(restored.result.current.libraryProjects).toContainEqual(another)
 await waitFor(() => expect(window.electronAPI.git.getStatus).toHaveBeenCalledWith(another.path))
})

it('keeps a new explicit selection when a slower device read returns the previous repository', async () => {
 localStorage.clear()
 let finish!: (value: string) => void
 const pending = new Promise<string>(resolve => { finish = resolve })
 const set = vi.fn().mockResolvedValue(undefined)
 window.electronAPI.localState = {
  get: async <T,>(key: string) => (key === GIT_CURRENT_REPO_KEY ? await pending as T : null),
  set
 }
 const page = renderHook(() => useGitRepository())
 act(() => page.result.current.setRepoPath('/new-repo'))
 await act(async () => { finish('/old-repo'); await pending })
 expect(page.result.current.repoPath).toBe('/new-repo')
 expect(set.mock.calls.filter(([key]) => key === GIT_CURRENT_REPO_KEY)).toEqual([[GIT_CURRENT_REPO_KEY, '/new-repo']])
})

it('stops Git watches and repository refresh while its cached page is hidden, and refreshes once on return', async () => {
 let visible = true
 const hook = renderHook(() => useGitRepository(), { wrapper: ({ children }) => createElement(WorkspaceVisible.Provider, { value: visible }, children) })
 await waitFor(() => expect(hook.result.current.isRepo).toBe(true))
 const stop = vi.mocked(window.electronAPI.watchStop)
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
 visible = false
 hook.rerender()
 await act(async () => { await Promise.resolve() })
 const calls = vi.mocked(window.electronAPI.git.getStatus).mock.calls.length
 const watches = vi.mocked(window.electronAPI.watchStart).mock.calls.length
 act(() => window.dispatchEvent(new Event('focus')))
 await act(async () => { await vi.advanceTimersByTimeAsync(3000); await hook.result.current.refresh() })
 expect(window.electronAPI.git.getStatus).toHaveBeenCalledTimes(calls)
 expect(window.electronAPI.watchStart).toHaveBeenCalledTimes(watches)
 expect(stop).toHaveBeenCalled()
 visible = true
 hook.rerender()
 await act(async () => { await Promise.resolve() })
 expect(vi.mocked(window.electronAPI.git.getStatus).mock.calls.length).toBeGreaterThan(calls)
})
