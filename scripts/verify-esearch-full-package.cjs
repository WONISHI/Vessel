/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')
const required = [
  'out/main/main.cjs', 'out/main/preload.cjs',
  ...['capture','editor','setting','ding','dingPicker','recorderTip','longControl','browser_bg','translator','translate','photoEditor','videoEditor','aiVision'].map(name=>`out/renderer/${name}.html`),
  'assets/fonts/FiraCode-Regular.woff2','assets/fonts/FiraCode-Bold.woff2','assets/fonts/LICENSE',
  'assets/onnx/ppocr/ppocr6_small_det.onnx','assets/onnx/ppocr/ppocr6_small_rec.onnx','assets/onnx/ppocr/doc_cls.onnx','assets/onnx/ppocr/dic.txt','assets/onnx/seg/seg.onnx',
  'assets/bergamot/runtime.json','LICENSE','NOTICE','build-scripts/prepare-esearch-full.mjs','build-scripts/prepare-esearch-full-assets.cjs'
]
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
async function verify(resources) {
  const directory = path.join(resources, 'app.asar.unpacked/node_modules/@vessel/esearch-full')
  const original = path.resolve(__dirname, '../packages/@vessel/esearch-full')
  for (const file of required) {
    const actual = await fs.readFile(path.join(directory, 'dist', file))
    const expected = await fs.readFile(path.join(original, 'dist', file))
    if (!actual.length || digest(actual) !== digest(expected)) throw new Error(`Complete eSearch resource missing or stale: ${file}`)
  }
  for (const file of ['upstream/LICENSE', 'upstream/src/renderer/clip/clip_window.ts', 'upstream/src/main/main.ts', 'electron-host.ts', 'UPSTREAM.md']) await fs.access(path.join(directory, file))
  const runtime = JSON.parse(await fs.readFile(path.join(directory, 'dist/assets/bergamot/runtime.json'), 'utf8'))
  const wasm = await fs.readFile(path.join(directory, 'dist/assets/bergamot', runtime.asset))
  if (runtime.hash && digest(wasm) !== runtime.hash) throw new Error('Bergamot runtime checksum mismatch')
  console.log('Complete in-process eSearch module, original source and offline resources verified')
}
module.exports = verify
module.exports.required = required
