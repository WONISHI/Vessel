import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild')
import { cp, mkdir, writeFile, readFile, readdir, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'packages/@vessel/esearch-capture')
const output = path.join(root, 'src/renderer/public/vendor/esearch')
await mkdir(output, { recursive: true })
const options = { bundle: true, format: 'esm', platform: 'browser', target: 'chrome142', minify: true, legalComments: 'eof', define: { 'process.platform': 'globalThis.__vesselESearchData.platform' } }
await build({ ...options, entryPoints: [path.join(source, 'index.ts')], outfile: path.join(output, 'capture.js') })
await build({ ...options, entryPoints: [path.join(source, 'upstream/src/renderer/clip/edgeWorker.ts')], outfile: path.join(output, 'edge-worker.js') })
await cp(path.join(source, 'upstream/src/renderer/assets/icons'), path.join(output, 'icons'), { recursive: true })
for (const name of ['root.css', 'clip.css']) await cp(path.join(source, 'upstream/src/renderer/css', name), path.join(output, name))
await cp(path.join(source, 'upstream/LICENSE'), path.join(output, 'LICENSE'))
await cp(path.join(source, 'UPSTREAM.md'), path.join(output, 'UPSTREAM.md'))
// Preserve dependency notices alongside the bundled JavaScript and WASM.
const notices = path.join(output, 'third-party')
await mkdir(notices, { recursive: true })
for (const name of ['fabric', '@erase2d/fabric', 'chroma-js', 'hotkeys-js', 'dkh-ui', 'picture_match', 'edge_det', 'bmp-js', 'buffer']) {
  const directory = await realpath(path.join(source, 'node_modules', name))
  const metadata = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'))
  await writeFile(path.join(notices, `${name.replace('/', '-')}-package.json`), JSON.stringify({ name, version: metadata.version, license: metadata.license, repository: metadata.repository }, null, 2))
  for (const file of await readdir(directory)) {
    if (/^(licen[cs]e|copying|notice)(\.|$)/i.test(file)) await cp(path.join(directory, file), path.join(notices, `${name.replace('/', '-')}-${file}`))
  }
}
await writeFile(path.join(output, 'NOTICE'), 'Vessel screenshot editor includes adapted eSearch capture code, licensed under GPL-3.0. Source and modifications: packages/@vessel/esearch-capture. https://github.com/xushengfeng/eSearch\n')
console.log('Prepared eSearch screenshot editor')
