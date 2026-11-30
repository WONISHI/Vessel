import { createRequire } from 'node:module'
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
const require = createRequire(import.meta.url)
const builderRequire = createRequire(require.resolve('electron-builder'))
const asar = createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar')
const { FileMatcher } = builderRequire('app-builder-lib/out/fileMatcher')
const verify = require('../../scripts/verify-esearch-package.cjs')
it('ships only the adapted source and validates the actual archived screenshot assets', async () => {
 const config = require('../../package.json').build.extraResources.find((entry: any) => entry.to === 'licenses/esearch-capture')
 const source = path.resolve(config.from)
 const filter = new FileMatcher(source, '/unused', (s: string) => s, config.filter).createFilter()
 const file = { isDirectory: () => false }
 expect(filter(path.join(source, 'upstream/LICENSE'), file)).toBe(true)
 expect(filter(path.join(source, 'bridge.ts'), file)).toBe(true)
 expect(filter(path.join(source, 'node_modules/fabric/dist/index.mjs'), file)).toBe(false)
 const temp = await mkdtemp(path.join(tmpdir(), 'vessel-esearch-package-'))
 try {
  const runtime = path.join(temp, 'app/out/renderer/vendor/esearch')
  await mkdir(runtime, { recursive: true })
  for (const name of ['capture.js', 'edge-worker.js', 'root.css', 'clip.css', 'NOTICE', 'LICENSE']) await cp(path.resolve('src/renderer/public/vendor/esearch', name), path.join(runtime, name))
  await asar.createPackage(path.join(temp, 'app'), path.join(temp, 'app.asar'))
  const notice = path.join(temp, 'licenses/esearch-capture/upstream')
  await mkdir(path.join(notice, 'src/renderer/clip'), { recursive: true })
  await cp(path.join(source, 'upstream/LICENSE'), path.join(notice, 'LICENSE'))
  await cp(path.join(source, 'upstream/src/renderer/clip/clip_window.ts'), path.join(notice, 'src/renderer/clip/clip_window.ts'))
  await verify(temp)
  await rm(path.join(notice, 'LICENSE'))
  await expect(verify(temp)).rejects.toThrow()
 } finally { asar.uncache(path.join(temp, 'app.asar')); await rm(temp, { recursive: true, force: true }) }
})
