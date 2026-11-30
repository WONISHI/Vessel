/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const { app, BrowserWindow, nativeImage } = require('electron')
app.on('window-all-closed', () => {})
const root = path.resolve(__dirname, '..')
const output = path.join(root, 'src/renderer/public/vendor/esearch')
const pin = process.argv.includes('--pin')
const screenshot = process.argv.find(arg => arg.startsWith('--output='))?.slice(9)
app.whenReady().then(async () => {
  const scale = Number(process.argv.find(arg => arg.startsWith('--scale='))?.slice(8) || 1)
  const logicalWidth = 1200, logicalHeight = 800
  const width = logicalWidth * scale, height = logicalHeight * scale
  const bytes = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    const grid = (Math.floor(x / 80) + Math.floor(y / 80)) % 2
    bytes[i] = grid ? 235 : 250; bytes[i + 1] = grid ? 220 : 245; bytes[i + 2] = grid ? 210 : 240; bytes[i + 3] = 255
  }
  const image = nativeImage.createFromBitmap(bytes, { width, height }).toDataURL()
  const window = new BrowserWindow({ width: logicalWidth, height: logicalHeight, useContentSize: true, show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  window.webContents.on('console-message', (event) => { if (event.level >= 2) console.error(event.message.slice(0, 400)) })
  const html = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data:; worker-src 'self' blob:;"><link rel="stylesheet" href="${pathToFileURL(path.join(output, 'root.css'))}"><link rel="stylesheet" href="${pathToFileURL(path.join(output, 'clip.css'))}"><body class="window_bg"></body>`
  const temp = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'vessel-esearch-smoke-'))
  const file = path.join(temp, 'index.html'); await fs.writeFile(file, html)
  const timeout = setTimeout(() => { console.error('eSearch smoke timed out'); app.exit(1) }, 20000)
  try {
    await window.loadFile(file)
    await window.webContents.executeJavaScript(`window.__vesselESearchData = ${JSON.stringify({ platform: process.platform, canScroll: true, mode: 'capture', image, display: { id: 1, bounds: { x: 0, y: 0, width: logicalWidth, height: logicalHeight }, size: { width: logicalWidth, height: logicalHeight }, scaleFactor: scale } })}; window.__shotCalls = []; window.screenshotAPI = { ready: async () => window.__shotCalls.push('ready'), close: async () => window.__shotCalls.push('close'), writeImage: async image => window.__copied = image, saveImage: async (bytes,format) => { window.__saved = { bytes: bytes.byteLength, valid: bytes instanceof Uint8Array, format }; return false }, finish: async (image, pin) => { window.__pinned = image; window.__shotCalls.push(pin ? 'pin' : 'finish') }, capture: async () => window.__vesselESearchData.image, ignoreMouse: async () => {}, cursor: async () => ({x:0,y:0}) }; import(${JSON.stringify(pathToFileURL(path.join(output, 'capture.js')).href)}).then(() => true)`)
    const info = await window.webContents.executeJavaScript(`({ ready: window.__shotCalls, canvas: [...document.querySelectorAll('canvas')].map(c=>[c.width,c.height]), tools: [...document.querySelectorAll('#tool_bar > div')].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.getAttribute('data-title')), node: typeof require })`)
    assert(info.ready.includes('ready'), 'editor did not signal ready')
    assert.equal(info.node, 'undefined', 'renderer gained Node access')
    assert(info.canvas.some(([w,h])=>w===width&&h===height), 'screen dimensions lost')
    await window.webContents.executeJavaScript(`(() => { const clip = document.getElementById('clip_photo'); clip.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0,clientX:120,clientY:100})); clip.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,button:0,buttons:1,clientX:600,clientY:400})); return true })()`)
    await new Promise(resolve=>setTimeout(resolve,200))
    await window.webContents.executeJavaScript(`document.getElementById('clip_photo').dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0,clientX:600,clientY:400})); true`)
    await new Promise(resolve=>setTimeout(resolve,200))
    if (screenshot) await fs.writeFile(screenshot, (await window.webContents.capturePage()).toPNG())
    // Exercise the real format picker and binary bridge, leaving the editor open on cancellation.
    await window.webContents.executeJavaScript(`document.getElementById('tool_save').dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0})); document.querySelector('#suffix [data-value="png"]').click(); true`)
    await new Promise(resolve=>setTimeout(resolve,150))
    const saved = await window.webContents.executeJavaScript('window.__saved')
    assert(saved.valid && saved.bytes > 0 && saved.format === 'png', 'save bridge did not receive PNG bytes')
    await window.webContents.executeJavaScript(`document.getElementById(${JSON.stringify(pin ? 'tool_ding' : 'tool_copy')}).dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0})); true`)
    await new Promise(resolve=>setTimeout(resolve,300))
    const result = await window.webContents.executeJavaScript(`({image:window.__copied || window.__pinned, calls:window.__shotCalls})`)
    assert(result.image?.startsWith('data:image/png;base64,'), 'copy produced no PNG')
    assert.deepEqual(nativeImage.createFromDataURL(result.image).getSize(), {width:480 * scale + 1,height:300 * scale + 1})
    console.log(JSON.stringify({ ...info, copiedSize: nativeImage.createFromDataURL(result.image).getSize(), calls: result.calls, saved }))
  } finally { clearTimeout(timeout); window.destroy(); await fs.rm(temp,{recursive:true,force:true}) }
}).then(() => app.quit(), error => { console.error(error); app.exit(1) })
