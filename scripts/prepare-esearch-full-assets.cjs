/* eslint-disable @typescript-eslint/no-require-imports */
const path = require('node:path')
const fs = require('node:fs')
const root = path.resolve(__dirname, '../packages/@vessel/esearch-full')
process.chdir(path.join(root, 'dist'))
function checkResources() {
  for (const file of ['assets/fonts/FiraCode-Regular.woff2', 'assets/fonts/FiraCode-Bold.woff2', 'assets/fonts/LICENSE', 'assets/onnx/ppocr/ppocr6_small_det.onnx', 'assets/onnx/ppocr/ppocr6_small_rec.onnx', 'assets/onnx/ppocr/doc_cls.onnx', 'assets/onnx/ppocr/dic.txt', 'assets/onnx/seg/seg.onnx', 'assets/bergamot/runtime.json']) {
    if (!fs.existsSync(file) || !fs.statSync(file).size) throw new Error(`缺少 eSearch 原版资源 ${file}，请运行 node scripts/prepare-esearch-full-assets.cjs`)
  }
  const runtime = JSON.parse(fs.readFileSync('assets/bergamot/runtime.json', 'utf8'))
  if (!fs.existsSync(path.join('assets/bergamot', runtime.asset))) throw new Error('缺少 Bergamot WASM')
}
if (process.argv.includes('--check')) { checkResources(); process.exit(0) }
if (process.argv.includes('--ensure')) {
  try { checkResources(); process.exit(0) } catch { /* Download missing upstream resources on the first build. */ }
}
const config = require(path.join(root, 'upstream/electron-builder.config.js'))
config.beforePack().then(checkResources).catch(error => { console.error(error); process.exitCode = 1 })
