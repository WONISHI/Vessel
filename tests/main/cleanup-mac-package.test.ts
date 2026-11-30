import { createRequire } from 'node:module'
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
const require = createRequire(import.meta.url)
const cleanup = require('../../scripts/cleanup-mac-package.cjs')
const temps: string[] = []
afterEach(async () => { for (const temp of temps.splice(0)) await rm(temp, { recursive: true, force: true }) })
async function setup(targets = ['dmg', 'zip']) {
  const outDir = await mkdtemp(path.join(tmpdir(), 'vessel-mac-package-'))
  temps.push(outDir)
  const appOutDir = path.join(outDir, 'mac-arm64')
  const bundle = path.join(appOutDir, 'Vessel.app')
  await mkdir(path.join(bundle, 'Contents'), { recursive: true })
  await writeFile(path.join(bundle, 'Contents/Info.plist'), 'plist')
  const artifact = path.join(outDir, 'Vessel.dmg')
  await writeFile(artifact, 'installer')
  const context = { electronPlatformName: 'darwin', appOutDir, targets: targets.map(name => ({ name })), packager: { appInfo: { productFilename: 'Vessel' } } }
  const result = { outDir, artifactPaths: [artifact], platformToTargets: new Map([[{ nodeName: 'darwin' }, new Map(targets.map(name => [name, {}]))]]) }
  return { bundle, artifact, context, result }
}
it('cleans only the current verified staging app after installers exist, keeping archives and other copies', async () => {
  const { bundle, artifact, context, result } = await setup()
  const installed = path.join(result.outDir, 'Applications/Vessel.app')
  const old = path.join(result.outDir, 'mac-x64/Vessel.app')
  await mkdir(installed, { recursive: true }); await mkdir(old, { recursive: true })
  cleanup.rememberMacBundle(context)
  await cleanup(result)
  await expect(access(bundle)).rejects.toThrow()
  expect(await readFile(artifact, 'utf8')).toBe('installer')
  await access(installed); await access(old)
})
it.each([{ targets: [] }, { targets: ['dir'] }, { targets: ['dmg', 'dir'] }])('retains intentional directory builds ($targets)', async ({ targets }) => {
  const { bundle, context, result } = await setup(targets)
  cleanup.rememberMacBundle(context)
  await cleanup(result)
  await access(bundle)
})
it('retains the bundle if an artifact is missing or empty', async () => {
  const { bundle, artifact, context, result } = await setup()
  await writeFile(artifact, '')
  cleanup.rememberMacBundle(context)
  await expect(cleanup(result)).rejects.toThrow('missing/empty artifact')
  await access(bundle)
})
it('never follows a staging directory symlink', async () => {
  const { bundle, context, result } = await setup()
  const staging = path.dirname(bundle)
  const elsewhere = path.join(result.outDir, 'elsewhere')
  await mkdir(elsewhere)
  await rm(staging, { recursive: true })
  await mkdir(path.join(elsewhere, 'Vessel.app/Contents'), { recursive: true })
  await writeFile(path.join(elsewhere, 'Vessel.app/Contents/Info.plist'), 'plist')
  await symlink(elsewhere, staging)
  cleanup.rememberMacBundle(context)
  await cleanup(result)
  await access(path.join(elsewhere, 'Vessel.app'))
})
