/* eslint-disable @typescript-eslint/no-require-imports */
const { createRequire } = require('node:module')
const fs = require('node:fs/promises')
const path = require('node:path')
module.exports = async function verifyESearchPackage(resources) {
  const builderRequire = createRequire(require.resolve('electron-builder'))
  const asar = createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar')
  const archive = path.join(resources, 'app.asar')
  for (const file of ['capture.js', 'edge-worker.js', 'root.css', 'clip.css', 'NOTICE', 'LICENSE']) {
    const actual = asar.extractFile(archive, `out/renderer/vendor/esearch/${file}`)
    const expected = await fs.readFile(path.resolve(__dirname, '../src/renderer/public/vendor/esearch', file))
    if (!actual.equals(expected)) throw new Error(`eSearch resource missing or stale: ${file}`)
  }
  await fs.access(path.join(resources, 'licenses/esearch-capture/upstream/LICENSE'))
  await fs.access(path.join(resources, 'licenses/esearch-capture/upstream/src/renderer/clip/clip_window.ts'))
  console.log('Packaged eSearch capture assets and source notices OK')
}
