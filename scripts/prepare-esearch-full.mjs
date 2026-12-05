import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { build: esbuild } = createRequire(require.resolve('vite/package.json'))('esbuild')
const { build: viteBuild } = await import('vite')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = path.join(root, 'packages/@vessel/esearch-full')
const source = path.join(pkg, 'upstream')
const output = path.join(pkg, 'dist')
const hashes = JSON.parse(await readFile(path.join(pkg, 'UPSTREAM.sha256.json'), 'utf8'))
await Promise.all(Object.entries(hashes).map(async ([file, hash]) => {
  const bytes = await readFile(path.join(source, file))
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error(`原版 eSearch 源码发生变化：${file}。宿主适配请集中在 electron-host.ts / 构建脚本。`)
}))
const host = path.join(pkg, 'electron-host.ts')
const main = path.join(source, 'src/main/main.ts')
const namespace = code => code.replaceAll('const name = "ipc";', 'const name = "vessel-esearch:ipc";').replaceAll('"store",', '"vessel-esearch:store",')
function mainSource(code) {
  code = namespace(code)
  code = `import { captureDesktopFrame, configureCaptureToolbar, createEmbeddedSettingsView } from ${JSON.stringify(host)};\nlet captureDisplayId: number | undefined;\n` + code.replace('store.setDefaultData(defaultSetting);', 'store.setDefaultData(defaultSetting);\nconfigureCaptureToolbar(store);')
  code = code.replace('join(tmpdir(), "eSearch")', 'join(tmpdir(), "vessel-esearch")')
  code = code.replaceAll('!app.isPackaged && process.env.ELECTRON_RENDERER_URL', 'false')
  code = code.replace('app.whenReady().then(() => {', 'export const ready = app.whenReady().then(() => {')
  code = code.replace(/process\.on\("uncaughtException",[\s\S]*?\n\}\);\n\nprocess\.on\("unhandledRejection",[\s\S]*?\n\}\);/, '')
  code = code.replace(/ {4}argRun\(process\.argv, true\)[\s\S]*?\n {4}\}\);/, '')
  code = code.replace('if (store.get("托盘") !== "无") {', 'if (false) {')
  code = code.replace('if (store.get("启动提示"))', 'if (false)')
  code = code.replace('    crashReporter.start({ uploadToServer: false });', '')
  code = code.replace('    nativeTheme.themeSource = store.get("全局.深色模式");', '')
  code = code.replace('    setMenu();', '')
  code = code.replace('if (store.get("更新.频率") === "start") checkUpdate();', '')
  // Keep the capture's monitor and the overlay's monitor in sync if the cursor
  // moves while the image is being read.
  code = code.replace('mainOn("clip_show", () => {\n    fullScreen();', 'mainOn("clip_show", () => {\n    fullScreen(captureDisplayId);')
  code = code.replace('async function sendCaptureEvent(data?: Buffer, type?: 功能) {', 'async function sendCaptureEvent(data?: Buffer, type?: 功能, displayId?: number, desktopFrame?: Buffer) {')
  code = code.replace(
    '        screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id,\n        type,\n        process.pid,',
    '        captureDisplayId = displayId ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id,\n        type,\n        process.pid,\n        desktopFrame,'
  )
  return code + `
const captureReady = new WeakSet();
const captureWaiters = new Map();
mainOn("vessel_capture_ready", (_args, event) => {
  captureReady.add(event.sender);
  captureWaiters.get(event.sender.id)?.();
  captureWaiters.delete(event.sender.id);
});
export async function startCapture(image?: Buffer) {
  await ready;
  if (clipWindow && !clipWindow.isDestroyed() && clipWindow.isVisible()) return;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const desktopFrame = !image && process.platform === "darwin" && !store.get("额外截屏器.命令") ? await captureDesktopFrame(display) : undefined;
  const win = await getClipWin();
  if (!captureReady.has(win.webContents)) await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      captureWaiters.delete(win.webContents.id);
      reject(new Error("原版截图编辑器初始化超时"));
    }, 20000);
    captureWaiters.set(win.webContents.id, () => { clearTimeout(timer); resolve(); });
  });
  await sendCaptureEvent(image, undefined, display.id, desktopFrame);
}
export async function openSettings() { await ready; await createSettingWindow(); }
export async function createSettingsView() {
  await ready;
  const view = createEmbeddedSettingsView(baseWinConfig().webPreferences || {});
  try {
    await view.webContents.session.setProxy(store.get("代理"));
    await view.webContents.loadFile(mainUrl("setting.html"));
    view.webContents.setZoomFactor(store.get("全局.缩放") || 1.0);
    await view.webContents.insertCSS('[data-name="_exit"] { display: none !important; }');
    return view;
  } catch (error) {
    if (!view.webContents.isDestroyed()) view.webContents.close();
    throw error;
  }
}
export function togglePins() {
  const list = [...dingOverlayList.entries().map(([, value]) => value.win), ...dingSingleList.values()].filter(win => !win.isDestroyed());
  const hide = list.some(win => win.isVisible());
  for (const win of list) { if (hide) win.hide(); else win.showInactive(); }
}
`

}
await rm(path.join(root, 'src/renderer/public/vendor/esearch'), { recursive: true, force: true })
await mkdir(path.join(output, 'out/main'), { recursive: true })
await esbuild({ entryPoints: [main], outfile: path.join(output, 'out/main/main.cjs'), bundle: true, platform: 'node', format: 'cjs', packages: 'external', target: 'node22', define: { 'import.meta.env.DEV': 'false', '__dirname': '__vesselESearchDir' }, banner: { js: `const __vesselESearchDir = __dirname.replace('app.asar'+require('node:path').sep, 'app.asar.unpacked'+require('node:path').sep);` }, plugins: [{
  name: 'vessel-esearch-host', setup(build) {
    build.onResolve({ filter: /^xtranslator$/ }, () => ({ path: path.join(pkg, 'node_modules/xtranslator/dist/xtranslator.es.js') }))
    build.onResolve({ filter: /^electron$/ }, args => args.importer === host ? { path: 'electron', external: true } : { path: host })
    build.onLoad({ filter: /\.ts$/ }, async args => {
      let contents = args.path === main ? mainSource(await readFile(args.path, 'utf8')) : namespace(await readFile(args.path, 'utf8'))
      if (args.path === path.join(source, 'lib/ipc.ts')) contents = `import { sendToESearchRenderer } from ${JSON.stringify(host)};\n` + contents.replace('webContents.send(name, key, data);', 'sendToESearchRenderer(webContents, name, key, data);')
      return { contents, loader: 'ts' }
    })
  }
}] })
await writeFile(path.join(output, 'out/main/preload.cjs'), `const { createRequire } = require('node:module'); const { fileURLToPath } = require('node:url'); const { dirname, sep } = require('node:path'); const file = fileURLToPath(location.href); window.require = createRequire(file.replace('app.asar.unpacked'+sep, 'app.asar'+sep)); window.__dirname = dirname(file).replace('app.asar'+sep, 'app.asar.unpacked'+sep);
`)
const pages = ['editor', 'capture', 'setting', 'ding', 'dingPicker', 'recorderTip', 'longControl', 'browser_bg', 'translator', 'translate', 'photoEditor', 'videoEditor', 'aiVision']
await viteBuild({ configFile: false, root: path.join(source, 'src/renderer'), base: './', publicDir: false, define: { 'process.platform': 'process.platform' }, build: { outDir: path.join(output, 'out/renderer'), emptyOutDir: true, assetsInlineLimit: 0, target: 'chrome142', rollupOptions: { input: Object.fromEntries(pages.map(name => [name, path.join(source, `src/renderer/${name}.html`)])) } }, plugins: [{ name: 'vessel-esearch-ipc', enforce: 'pre', transform(code, id) { if (id.endsWith('.ts')) {
      const entry = /\/(clip\/clip_window|editor\/editor|setting\/setting|ding\/(ding|picker)|recorderTip\/recorderTip|longControl\/longControl|browser_bg\/browser_bg|translator\/translator|translate\/translate|photoEditor\/photoEditor|videoEditor\/videoEditor|aiVision\/aiVision)\.ts$/.test(id)
      let content = namespace(code)
      if (id.endsWith('/clip/clip_window.ts')) {
        content = content.replace('if (win.pid === mainPid) return false;', 'if (win.pid === mainPid && require("electron").ipcRenderer.sendSync("vessel-esearch:is-owned-window", win.id)) return false;')
        content = content.replace('[_displays, imgBuffer, mainid, act, pid]) => {', '[_displays, imgBuffer, mainid, act, pid, desktopFrame]) => {')
        content = content.replace('    await setScreen(i);\n    const nowScreen', `    screenShotCache.clear();
    if (desktopFrame && wx.type === "normal") {
        const [snapshot] = (await screenShots(undefined, Buffer.from(desktopFrame))).screen;
        screenShotCache.set(i.id, (await snapshot.capture()).toImageData());
    }
    await setScreen(i);
    const nowScreen`)
      }
      return content + (id.endsWith('/clip/clip_window.ts') ? '\nrenderSend("vessel_capture_ready", []);' : '') + (entry ? '\nrequire("electron").ipcRenderer.send("vessel-esearch:renderer-ready");' : '')
    } } }] })
await cp(path.join(source, 'assets'), path.join(output, 'assets'), { recursive: true })
await cp(path.join(source, 'lib/translate'), path.join(output, 'lib/translate'), { recursive: true })
await cp(path.join(source, 'LICENSE'), path.join(output, 'LICENSE'))
await writeFile(path.join(output, 'NOTICE'), 'eSearch 15.8.0, GPL-3.0. Upstream source revision 1d3490cd288d583fd397f174d026a072ceda8d95. Integrated into the Vessel Electron process; no separate application runtime. See @vessel/esearch-full/UPSTREAM.md.\n')
console.log('Prepared complete in-process eSearch module')

await mkdir(path.join(output, 'build-scripts'), { recursive: true })
for (const name of ['prepare-esearch-full.mjs', 'prepare-esearch-full-assets.cjs']) await cp(path.join(root, 'scripts', name), path.join(output, 'build-scripts', name))
