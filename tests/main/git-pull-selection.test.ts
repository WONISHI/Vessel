import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { gitService } from '../../src/main/modules/git/git-service'

it.each(['merge','pending','rebase'] as const)('pulls selected remote with %s options', async (mode) => {
 const directory = await mkdtemp(join(tmpdir(),'vessel-pull-'))
 const source = join(directory,'source'), local = join(directory,'local'), remote = join(directory,'remote.git')
 const git = (cwd:string,...args:string[]) => execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
 const identity = (cwd:string) => { git(cwd,'config','user.name','Test'); git(cwd,'config','user.email','test@example.com'); git(cwd,'config','commit.gpgsign','false') }
 try {
  await mkdir(source)
  git(source,'init','--quiet','--initial-branch=main'); identity(source)
  await writeFile(join(source,'base'),'base'); git(source,'add','.'); git(source,'commit','-m','base')
  git(directory,'init','--quiet','--bare',remote); git(source,'remote','add','origin',remote); git(source,'push','origin','main')
  git(directory,'clone','--quiet','--branch','main',remote,local); identity(local)
  await writeFile(join(source,'remote-change'),'remote'); git(source,'add','.'); git(source,'commit','-m','remote update'); git(source,'push','origin','main')
  await writeFile(join(local,'local-change'),'local'); git(local,'add','.'); git(local,'commit','-m','local update')
  await gitService.pull(local,'origin','main',{commit:mode!=='pending',log:true,noFastForward:true,rebase:mode==='rebase'})
  await access(join(local,'remote-change')); await access(join(local,'local-change'))
  if (mode==='pending') await access(join(local,'.git','MERGE_HEAD'))
  else {
   const parents = git(local,'rev-list','--parents','-n','1','HEAD').split(' ')
   expect(parents).toHaveLength(mode==='merge'?3:2)
   if(mode==='merge') expect(git(local,'log','-1','--format=%B')).toContain('remote update')
  }
 } finally { await rm(directory,{recursive:true,force:true}) }
})

it('stops the active pull transport, preserves local work, scopes cancellation, and allows retry', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'vessel-cancel-pull-'))
 const source = join(directory, 'source'), local = join(directory, 'local'), remote = join(directory, 'remote.git')
 const marker = join(directory, 'started'), transport = join(directory, 'upload-pack')
 const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
 const id = 'cancel-pull-test'
 let outcome: Promise<unknown> | undefined
 try {
  await mkdir(source)
  git(source, 'init', '--quiet', '--initial-branch=main')
  git(source, 'config', 'user.name', 'Test'); git(source, 'config', 'user.email', 'test@example.com'); git(source, 'config', 'commit.gpgsign', 'false')
  git(source, 'commit', '--quiet', '--allow-empty', '-m', 'base')
  git(directory, 'init', '--quiet', '--bare', remote)
  git(source, 'remote', 'add', 'origin', remote); git(source, 'push', 'origin', 'main')
  git(directory, 'clone', '--quiet', '--branch', 'main', remote, local)
  const originalHead = git(local, 'rev-parse', 'HEAD')
  await writeFile(join(local, 'unsaved-work'), 'keep this work')
  git(source, 'commit', '--quiet', '--allow-empty', '-m', 'remote update'); git(source, 'push', 'origin', 'main')
  await writeFile(transport, `#!/bin/sh\necho started > '${marker}'\nsleep 30\nexec git-upload-pack "$@"\n`, { mode: 0o755 })
  git(local, 'config', 'remote.origin.uploadpack', transport)
  outcome = gitService.pull(local, 'origin', 'main', undefined, id).catch(error => error)
  await vi.waitFor(() => expect(existsSync(marker)).toBe(true), { timeout: 5000 })
  expect(await gitService.cancelPull(source, id)).toBe(false)
  expect(await gitService.cancelPull(local, 'another-task')).toBe(false)
  await expect(gitService.pull(local, 'origin', 'main', undefined, id)).rejects.toThrow('拉取任务已存在')
  const started = Date.now()
  expect(await gitService.cancelPull(local, id)).toBe(true)
  expect(await outcome).toEqual(new Error('拉取已取消'))
  expect(Date.now() - started).toBeLessThan(3000)
  expect(git(local, 'rev-parse', 'HEAD')).toBe(originalHead)
  expect(git(local, 'status', '--porcelain')).toContain('?? unsaved-work')
  expect(await gitService.cancelPull(local, id)).toBe(false)
  git(local, 'config', '--unset', 'remote.origin.uploadpack')
  await gitService.pull(local, 'origin', 'main', undefined, id)
  expect(git(local, 'rev-parse', 'HEAD')).toBe(git(source, 'rev-parse', 'HEAD'))
  expect(await gitService.cancelPull(local, id)).toBe(false)
 } finally {
  await gitService.cancelPull(local, id)
  await outcome
  await rm(directory, { recursive: true, force: true })
 }
}, 10000)
