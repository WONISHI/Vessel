/* eslint-disable @typescript-eslint/no-require-imports */
const { app, BrowserWindow, nativeImage, Menu, dialog, screen, desktopCapturer } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const assert = require('node:assert/strict')
const temp = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'vessel-esearch-full-'))
app.setPath('userData', temp)
app.on('window-all-closed', () => {})
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(action, label) {
  for (let i = 0; i < 100; i++) { const result = await action(); if (result) return result; await sleep(100) }
  throw new Error(`Timed out: ${label}`)
}
app.whenReady().then(async () => {
  const timeout = setTimeout(() => { console.error('eSearch smoke timeout'); app.exit(1) }, 60000)
  const errors = []
  const recordSynthetic = process.argv.includes('--record')
  app.on('web-contents-created', (_event, contents) => {
    contents.on('console-message', event => { if (event.level === 'error' || event.level === 3) errors.push(event.message) })
    contents.on('render-process-gone', (_event, detail) => errors.push(detail.reason))
    if (recordSynthetic) contents.on('dom-ready', () => {
      if (!contents.getURL().includes('videoEditor.html')) return
      contents.setBackgroundThrottling(false)
      void contents.executeJavaScript(`(() => {
        const Enc = VideoEncoder, Dec = VideoDecoder;
        window.__framesEncoded = 0; window.__framesDecoded = 0;
        window.VideoEncoder = new Proxy(Enc, {construct(Target, [init]) {return new Target({...init, output(chunk, meta) {window.__framesEncoded++;init.output(chunk, meta)}})}});
        window.VideoDecoder = new Proxy(Dec, {construct(Target, [init]) {return new Target({...init, output(frame) {window.__framesDecoded++;init.output(frame)}})}});
        navigator.mediaDevices.getUserMedia = async () => {
          window.__framesEncoded = 0;
          const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 400;
          const ctx = canvas.getContext('2d'); let frame = 0;
          ctx.fillRect(0,0,600,400);
          const stream = canvas.captureStream(15); window.__syntheticStream = stream;
          setInterval(() => { ctx.fillStyle = frame++ % 2 ? '#abd' : '#def';ctx.fillRect(0,0,600,400);ctx.fillStyle = '#123';ctx.font = '40px sans-serif';ctx.fillText('Vessel '+frame,50,100);stream.getVideoTracks()[0].requestFrame?.(); }, 50);
          return stream;
        };
        return true;
      })()`)
    })
  })
  const resources = process.argv.find(arg => arg.startsWith('--resources='))?.slice(12)
  const runtime = require(resources ? path.join(resources, 'app.asar/node_modules/@vessel/esearch-full/dist/out/main/main.cjs') : path.resolve(__dirname, '../packages/@vessel/esearch-full/dist/out/main/main.cjs'))
  const hostMenu = Menu.getApplicationMenu()
  await runtime.ready
  assert.equal(app.getPath('userData'), temp)
  assert.equal(Menu.getApplicationMenu(), hostMenu)
  const fixture = new BrowserWindow({ width: 1200, height: 800, show: false, useContentSize: true })
  await fixture.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:40px;background:white;color:black;font:48px sans-serif"><p>Vessel Screenshot OCR</p><p>原版截图功能测试</p><p>1234567890</p></body>'))
  const image = (await fixture.webContents.capturePage()).resize({ width: 1200, height: 800 })
  fixture.destroy()
  const start = async () => {
    await sleep(200)
    await runtime.startCapture(image.toPNG())
    const window = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('capture.html'))
    assert(window)
    await until(() => window.webContents.executeJavaScript(`document.querySelector('#main_photo')?.width === 1200 || [...document.querySelectorAll('canvas')].some(c=>c.width===1200&&c.height===800)`), 'image initialized')
    return window
  }
  const click = (window, name) => window.webContents.executeJavaScript(`document.getElementById(${JSON.stringify(name)}).dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}));true`)
  let capture = await start()
  const tools = await capture.webContents.executeJavaScript(`({tools:[...document.querySelectorAll('#tool_bar>div')].map(e=>e.id),canvas:[...document.querySelectorAll('canvas')].map(c=>[c.width,c.height])})`)
  for (const tool of ['screens','ocr','search','QR','open','ding','dingLive','record','long','translate','editor','copy','save']) assert(tools.tools.includes(`tool_${tool}`), `Missing original tool ${tool}`)
  if (process.argv.includes('--toolbar-only')) {
    const size = await capture.webContents.executeJavaScript(`(() => {const r=document.querySelector('#tool_bar>div').getBoundingClientRect();return {width:r.width,height:r.height}})()`)
    assert.deepEqual(size, { width: 32, height: 32 })
    console.log(JSON.stringify({ toolbar: size, tools: tools.tools.length, errors }))
    assert.equal(errors.length, 0)
    for (const window of BrowserWindow.getAllWindows()) window.destroy()
    clearTimeout(timeout)
    return
  }
  // Exercise original save IPC and SVG support; cancel dialogs are not substituted.
  const savedFile = path.join(temp, 'selection.png')
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: savedFile })
  await click(capture, 'tool_save')
  await until(() => capture.webContents.executeJavaScript(`!!document.querySelector('#suffix [data-value="png"]')`), 'save formats')
  const formats = await capture.webContents.executeJavaScript(`[...document.querySelectorAll('#suffix [data-value]')].map(el=>el.dataset.value)`)
  assert(formats.includes('svg'), 'Original SVG saving missing')
  await capture.webContents.executeJavaScript(`document.querySelector('#suffix [data-value="png"]').click();true`)
  await until(() => fs.stat(savedFile).then(stat => stat.size > 0, () => false), 'saved image')
  assert.deepEqual(nativeImage.createFromPath(savedFile).getSize(), { width: 1200, height: 800 })
  await until(() => !capture.isVisible(), 'save finished')
  capture = await start()
  await click(capture, 'tool_ding')
  const pin = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('ding.html')), 'native pin')
  await until(() => !pin.webContents.isLoading(), 'pin loaded')
  assert(pin.isVisible())
  runtime.togglePins(); assert(!pin.isVisible())
  runtime.togglePins(); assert(pin.isVisible())
  pin.destroy()
  capture = await start()
  await click(capture, 'tool_editor')
  const editor = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('photoEditor.html')), 'advanced photo editor')
  await until(() => !editor.webContents.isLoading(), 'photo editor loaded')
  editor.destroy()
  await runtime.openSettings()
  const settings = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('setting.html')), 'upstream settings')
  await until(() => !settings.webContents.isLoading(), 'settings loaded')
  settings.destroy()
  capture = await start()
  await click(capture, 'tool_ocr')
  const ocr = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('editor.html')), 'OCR editor')
  const recognized = await until(() => ocr.webContents.executeJavaScript(`document.querySelector('textarea')?.value.includes('Vessel') ? document.querySelector('textarea').value : ''`), 'original OCR recognition')
  assert(recognized.includes('1234567890'))
  let recording = false
  if (recordSynthetic) {
    ocr.destroy()
    capture = await start()
    const display = screen.getPrimaryDisplay()
    desktopCapturer.getSources = async () => [{ id: 'screen:fixture:0', display_id: String(display.id), name: 'Synthetic fixture', thumbnail: image }]
    const fixed = { rect: [0, 0, 600, 400], id: String(display.id), w: 600, h: 400, r: 1 }
    await capture.webContents.executeJavaScript(`require('electron').ipcRenderer.send('vessel-esearch:ipc','clip_recordx',[${JSON.stringify(fixed)}]);true`)
    const recorder = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('videoEditor.html')), 'recorder')
    await until(() => recorder.webContents.executeJavaScript('window.__framesEncoded > 5'), 'synthetic frames encoded')
    await recorder.webContents.executeJavaScript(`document.querySelector('img[src*="stop_record"]').parentElement.click();true`)
    await until(() => recorder.webContents.executeJavaScript('window.__framesDecoded > 0'), 'recording timeline decoded')
    recording = true
  }
  console.log(JSON.stringify({ recording, ocr: true, tools: tools.tools, formats, savedSize: { width: 1200, height: 800 }, pin: true, editor: true, settings: true, errors, sameProcess: true }))
  assert.equal(errors.length, 0, errors.join('\n'))
  for (const window of BrowserWindow.getAllWindows()) window.destroy()
  clearTimeout(timeout)
}).then(() => app.quit(), error => { console.error(error); app.exit(1) })
