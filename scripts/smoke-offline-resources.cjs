/* eslint-disable @typescript-eslint/no-require-imports -- Standalone Electron verification runner. */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')

// Compile the real Office service/helpers together, then exercise only an isolated profile and generated staging.
// No installed application, user document or normal Vessel profile is opened by this check.
async function prepare() {
  const { build } = await import('vite')
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vessel-offline-resources-'))
  fs.mkdirSync(path.join(profile, 'main'))
  fs.mkdirSync(path.join(profile, 'resources'))
  fs.symlinkSync(path.join(root, 'out/renderer'), path.join(profile, 'renderer'), 'junction')
  fs.symlinkSync(path.join(root, 'build/office-runtime'), path.join(profile, 'resources/office'), 'junction')
  const result = await build({ configFile: false, publicDir: false, logLevel: 'error', build: { write: false, minify: 'esbuild', target: 'node22', lib: { entry: path.join(root, 'src/main/office/office.ts'), formats: ['cjs'] }, rollupOptions: { external: ['electron', /^node:/] } } })
  const output = (Array.isArray(result) ? result[0] : result).output.find(item => item.type === 'chunk' && item.isEntry)
  fs.writeFileSync(path.join(profile, 'main/office.cjs'), output.code)
  fs.writeFileSync('/private/tmp/vessel-offline-resources-smoke-profile', profile)
  return profile
}

async function run(profile) {
  const { app, BrowserWindow, ipcMain, session } = require('electron')
  app.setPath('userData', path.join(profile, 'user-data'))
  app.setAppPath(root)
  Object.defineProperty(app, 'isPackaged', { value: true })
  Object.defineProperty(process, 'resourcesPath', { value: path.join(profile, 'resources') })
  app.on('window-all-closed', () => {})
  const report = { office: [], compressedOfficeReads: 0, compressedModelRequests: 0, blockedRemoteRequests: 0 }
  const files = require('node:fs/promises'), read = files.readFile
  files.readFile = function (file, ...args) { if (String(file).endsWith('.br')) report.compressedOfficeReads++; return read.call(this, file, ...args) }
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  await app.whenReady()
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (/\/[a-f0-9]{64}\.gz(?:\?|$)/.test(details.url)) report.compressedModelRequests++
    const remote = /^https?:/.test(details.url) && !details.url.startsWith('http://127.0.0.1:')
    if (remote) report.blockedRemoteRequests++
    callback({ cancel: remote })
  })
  for (const [channel, value] of Object.entries({ 'settings:get': { theme: 'light', backup: {} }, 'settings:status': { running: false }, 'settings:workspace': null, 'app-state:get': null, 'app-state:set': null, 'markdown:pending': [] })) ipcMain.handle(channel, () => value)
  const service = require(path.join(profile, 'main/office.cjs'))
  const window = new BrowserWindow({ show: false, width: 1300, height: 850, webPreferences: { preload: path.join(root, 'out/preload/index.js'), sandbox: false } })
  service.registerOffice(window.webContents)
  const origin = await service.serveOffice()
  await window.loadURL(origin + '/office.html')
  const js = code => window.webContents.executeJavaScript(code)
  for (const label of ['新建 Word 文档', '新建 Excel 表格', '新建 PPT 演示文稿']) {
    await js(`document.querySelector('[aria-label="新建 Office 文档"]').click()`)
    await delay(150)
    await js(`Array.from(document.querySelectorAll('button')).find(button => button.textContent === ${JSON.stringify(label)}).click()`)
    let state
    for (let attempt = 0; attempt < 120; attempt++) {
      await delay(500)
      state = await js(`Array.from(document.querySelectorAll('iframe')).map(frame => { const inner = frame.contentDocument?.querySelector('iframe'); return { title: frame.title, canvas: inner?.contentDocument?.querySelectorAll('canvas').length || 0, ready: !!inner?.contentWindow?.Asc?.editor?.asc_DownloadAs } })`)
      if (state.length === report.office.length + 1 && state.every(item => item.canvas && item.ready)) break
    }
    assert.equal(state.length, report.office.length + 1)
    assert(state.every(item => item.canvas && item.ready), JSON.stringify(state))
    report.office.push(label)
    console.log('Office compressed runtime ready:', label)
  }
  assert(report.compressedOfficeReads > 0)
  const image = new BrowserWindow({ show: false, webPreferences: { preload: path.join(root, 'out/preload/index.js'), sandbox: false } })
  // Local HTTP makes chunk requests visible to webRequest; Chromium does not report all file:// Worker fetches.
  // Use the same real resource server, with remote HTTP still blocked, to assert compressed chunks were requested.
  await image.loadURL(origin + '/index.html#/image')
  const entry = fs.readdirSync(path.join(root, 'out/renderer/assets')).find(name => /^portrait-matting-.*\.js$/.test(name))
  const result = await image.webContents.executeJavaScript(`(async () => {
    const { portraitBackground } = await import('./assets/${entry}');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d'); context.fillStyle = 'white'; context.fillRect(0, 0, 128, 128); context.fillStyle = '#333'; context.beginPath(); context.arc(64, 64, 35, 0, Math.PI * 2); context.fill();
    const started = performance.now(); const output = await portraitBackground(canvas.toDataURL(), '#438edb', () => {});
    return { width: output.width, height: output.height, elapsed: performance.now() - started };
  })()`)
  assert.equal(result.width, 128); assert.equal(result.height, 128)
  assert(report.compressedModelRequests > 0, 'The actual production model must be read from compressed chunks')
  report.matting = result; report.pass = true
  fs.writeFileSync(path.join(profile, 'result.json'), JSON.stringify(report, null, 2))
  console.log('PASS offline resource compression:', JSON.stringify(report))
  image.destroy(); window.destroy(); app.quit()
}

if (process.argv.includes('--electron')) {
  const timer = setTimeout(() => { console.error('Offline resource smoke timed out'); require('electron').app.exit(1) }, 240000)
  timer.unref()
  run(process.env.VESSEL_OFFLINE_SMOKE_PROFILE).catch(error => { console.error(error); require('electron').app.exit(1) })
} else prepare().then(profile => {
  if (process.argv.includes('--prepare-only')) { console.log(profile); return }
  const env = { ...process.env, VESSEL_OFFLINE_SMOKE_PROFILE: profile }; delete env.ELECTRON_RUN_AS_NODE
  const child = require('node:child_process').spawn(require('electron'), [__filename, '--electron'], { env, stdio: 'inherit' })
  child.on('exit', code => { process.exitCode = code ?? 1 })
}).catch(error => { console.error(error); process.exitCode = 1 })
