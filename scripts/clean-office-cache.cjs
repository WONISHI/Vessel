/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS maintenance command. */
const { readdirSync, readFileSync, lstatSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { homedir } = require('node:os')
const { execFileSync } = require('node:child_process')

// Parse only the wire types used by Chromium's CacheStorage index; malformed input is never removed.
function fields(buffer) {
  let offset = 0
  const result = []
  const varint = () => {
    let value = 0, shift = 0
    while (offset < buffer.length && shift < 56) {
      const byte = buffer[offset++]; value += (byte & 127) * 2 ** shift
      if (!(byte & 128)) return value
      shift += 7
    }
    throw new Error('Invalid cache index')
  }
  while (offset < buffer.length) {
    const tag = varint(), wire = tag % 8, field = Math.floor(tag / 8)
    if (wire === 0) varint()
    else if (wire === 2) {
      const length = varint()
      if (offset + length > buffer.length) throw new Error('Invalid cache index')
      result.push([field, buffer.subarray(offset, offset + length)]); offset += length
    } else if (wire === 1) offset += 8
    else if (wire === 5) offset += 4
    else throw new Error('Unsupported cache index')
    if (offset > buffer.length) throw new Error('Invalid cache index')
  }
  return result
}
function isDisposableOfficeCache(index) {
  try {
    const entries = fields(index)
    const origin = entries.find(([key]) => key === 2)?.[1].toString()
    if (!origin || new URL(origin).hostname !== '127.0.0.1') return false
    const caches = entries.filter(([key]) => key === 1)
    return caches.length > 0 && caches.every(([, entry]) => {
      const name = fields(entry).find(([key]) => key === 1)?.[1].toString()
      return name?.startsWith('document_editor_static_')
    })
  } catch { return false }
}
function size(path) {
  const stat = lstatSync(path)
  if (stat.isSymbolicLink()) return 0
  return stat.isDirectory() ? readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0) : stat.size
}
function main() {
  const profile = process.argv.find(arg => arg.startsWith('--profile='))?.slice(10) || join(homedir(), 'Library/Application Support/vessel')
  const root = join(profile, 'WebStorage')
  const candidates = []
  for (const bucket of readdirSync(root, { withFileTypes: true })) {
    if (!bucket.isDirectory() || !/^\d+$/.test(bucket.name)) continue
    const directory = join(root, bucket.name, 'CacheStorage')
    try {
      if (lstatSync(directory).isSymbolicLink()) continue
      if (isDisposableOfficeCache(readFileSync(join(directory, 'index.txt')))) candidates.push({ directory, bytes: size(directory) })
    } catch { /* Unknown or absent caches are preserved. */ }
  }
  const bytes = candidates.reduce((sum, item) => sum + item.bytes, 0)
  console.log(`${candidates.length} disposable Office static caches, ${(bytes / 1024 ** 3).toFixed(2)} GiB`)
  if (!process.argv.includes('--apply')) { console.log('Dry run only. Quit Vessel before running with --apply.'); return }
  const processes = execFileSync('/bin/ps', ['-axo', 'comm'], { encoding: 'utf8' })
  if (processes.split('\n').some(command => /\/Vessel\.app\/Contents\/MacOS\/Vessel\s*$/i.test(command))) throw new Error('请先完全退出 Vessel，再清理 Office 静态缓存')
  for (const item of candidates) {
    // Revalidate immediately before deletion; leave dynamic/document caches untouched.
    if (!isDisposableOfficeCache(readFileSync(join(item.directory, 'index.txt')))) throw new Error('Cache changed; cleanup stopped')
    rmSync(item.directory, { recursive: true })
  }
  console.log(`Removed ${(bytes / 1024 ** 3).toFixed(2)} GiB of rebuildable static assets.`)
}
module.exports = { isDisposableOfficeCache }
if (require.main === module) main()
