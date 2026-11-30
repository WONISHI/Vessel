import { spawn } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { rgPath } from '@vscode/ripgrep'
type Day = { date: string; create: number; update: number; delete: number }
const jobs = new Map<string, Promise<Record<string, Day>>>()
export const ACTIVITY_IGNORED_DIRECTORIES = ['node_modules', 'dist', 'build', 'out', 'output', 'coverage', 'target', '.git', '.pnpm-store']
/** ripgrep is Rust-based; stream its results and bound filesystem metadata concurrency to eight. */
export async function scanWorkspaceActivity(root: string): Promise<Record<string, Day>> {
  if (typeof root !== 'string' || !isAbsolute(root)) throw new Error('工作区路径无效')
  const path = await realpath(root)
  if (!(await stat(path)).isDirectory()) throw new Error('请选择工作区目录')
  const pending = jobs.get(path)
  if (pending) return pending
  const operation = scan(path)
  jobs.set(path, operation)
  void operation.finally(() => { if (jobs.get(path) === operation) jobs.delete(path) }).catch(() => {})
  return operation
}
async function scan(root: string) {
  const args = ['--files', '--null', ...ACTIVITY_IGNORED_DIRECTORIES.flatMap(name => ['--glob', `!**/${name}/**`])]
  const child = spawn(rgPath.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1'), args, { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const completed = new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', code => code === 0 || code === 1 ? resolve() : reject(new Error('工作区文件枚举失败')))
  })
  // Attach rejection handling immediately, even while consuming stdout.
  void completed.catch(() => {})
  child.stderr?.resume()
  const days: Record<string, Day> = {}
  const since = Date.now() - 365 * 86400_000
  const add = (timestamp: number, kind: 'create' | 'update') => {
    if (timestamp < since) return
    const date = new Date(timestamp)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    const day = days[key] ??= { date: key, create: 0, update: 0, delete: 0 }
    day[kind]++
  }
  let rest = ''
  const read = async (file: string) => {
    const value = await stat(join(root, file)).catch(() => undefined)
    if (value?.isFile()) { add(value.mtimeMs, 'update'); add(value.birthtimeMs > 0 ? value.birthtimeMs : value.ctimeMs, 'create') }
  }
  const timeout = setTimeout(() => child.kill(), 120_000)
  timeout.unref()
  try {
    child.stdout!.setEncoding('utf8')
    for await (const chunk of child.stdout!) {
      const parts = (rest + chunk).split('\0')
      rest = parts.pop()!
      for (let i = 0; i < parts.length; i += 8) await Promise.all(parts.slice(i, i + 8).map(read))
    }
    if (rest) await read(rest)
    await completed
    return days
  } finally { clearTimeout(timeout); child.kill() }
}
