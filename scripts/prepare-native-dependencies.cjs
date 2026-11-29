/* eslint-disable @typescript-eslint/no-require-imports -- electron-builder loads CommonJS build hooks. */
const { execFileSync } = require('node:child_process')
const { writeFileSync, renameSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')

/** electron/rebuild invokes node-gyp directly, bypassing cpu-features' install-time probe. */
function prepareNativeDependencies(context = {}) {
  const appDir = context.appDir || resolve(__dirname, '..')
  let root
  try {
    const ssh = dirname(require.resolve('ssh2/package.json', { paths: [appDir] }))
    root = dirname(require.resolve('cpu-features/package.json', { paths: [ssh] }))
  } catch (error) {
    // ssh2's optional CPU optimization can be absent on supported installations.
    if (error.code === 'MODULE_NOT_FOUND') return true
    throw error
  }
  const output = execFileSync(process.execPath, [join(root, 'buildcheck.js')], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
  })
  JSON.parse(output) // Do not publish an incomplete probe result.
  const temporary = join(root, `buildcheck.gypi.${process.pid}.tmp`)
  writeFileSync(temporary, output)
  renameSync(temporary, join(root, 'buildcheck.gypi'))
  console.log('[native-deps] Prepared cpu-features/buildcheck.gypi')
  return true // Keep Electron ABI rebuilding enabled.
}
module.exports = prepareNativeDependencies
if (require.main === module) prepareNativeDependencies()
