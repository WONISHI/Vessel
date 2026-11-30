import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
const require = createRequire(import.meta.url)
const verify = require('../../scripts/verify-esearch-full-package.cjs')
const source = path.resolve('packages/@vessel/esearch-full')
it('keeps every vendored upstream file byte-for-byte and ships no separate Electron app', async () => {
  const manifest = JSON.parse(await readFile(path.join(source, 'UPSTREAM.sha256.json'), 'utf8'))
  await Promise.all(Object.entries(manifest).map(async ([name, hash]) => {
    expect(createHash('sha256').update(await readFile(path.join(source, 'upstream', name))).digest('hex'), name).toBe(hash)
  }))
  const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'))
  expect(pkg.dependencies).not.toHaveProperty('electron')
  const config = require('../../package.json')
  expect(config.dependencies['@vessel/esearch-full']).toBe('workspace:*')
  expect(config.build.extraResources.some((item: { to: string }) => item.to === 'licenses/esearch-capture')).toBe(false)
})
it('verifies complete physical runtime resources and rejects stale package contents', async () => {
  const resources = await mkdtemp(path.join(tmpdir(), 'vessel-esearch-package-'))
  try {
    const target = path.join(resources, 'app.asar.unpacked/node_modules/@vessel/esearch-full')
    await mkdir(target, { recursive: true })
    for (const file of ['dist', 'upstream', 'electron-host.ts', 'UPSTREAM.md']) await cp(path.join(source, file), path.join(target, file), { recursive: true })
    await verify(resources)
    await writeFile(path.join(target, 'dist/out/main/main.cjs'), 'stale runtime')
    await expect(verify(resources)).rejects.toThrow('missing or stale')
  } finally { await rm(resources, { recursive: true, force: true }) }
})
