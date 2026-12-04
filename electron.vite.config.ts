import { guestScriptPlugin } from "./src/shared/guest-script-plugin"
import { originalGitGraphPlugin } from "./src/shared/original-git-graph-plugin"
import react from "@vitejs/plugin-react"
import { defineConfig } from "electron-vite"
import { execFileSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { createRequire } from "node:module"
import { dirname, relative, resolve } from "path"
import svgr from "vite-plugin-svgr"
import { fileURLToPath } from "node:url"

const projectRoot = fileURLToPath(new URL(".", import.meta.url))

/** Resolves build inputs and aliases from this config file, independent of the launching directory. */
function resolveFromRoot(...paths: string[]): string {
  return resolve(projectRoot, ...paths)
}

// react-moment's CommonJS duration plugin expects the Moment function, not an ESM namespace.
const clockRequire = createRequire(createRequire(import.meta.url).resolve("react-live-clock"))
const momentCommonJS = clockRequire.resolve("moment/moment.js")

// main/preload 会通过 toString() / executeInMainWorld 将函数复制到另一个上下文。
// keepNames 会给嵌套函数加入模块级 __name 辅助变量，复制后该变量不存在，导致整个 preload 提前中断。
// 保留原始标识符，继续压缩语法与空白；同时保留许可证，不注入跨上下文不可用的名称辅助变量。
const runtimeEsbuildOptions = { keepNames: false, minifyIdentifiers: false, legalComments: "inline" as const }

/** Keep local assets offline without rewriting unchanged files on every build. */
function copyLocalAssets(source: string, destination: string) {
  cpSync(source, destination, {
    recursive: true,
    preserveTimestamps: true,
    filter(from, to) {
      const input = statSync(from)
      if (input.isDirectory()) return true
      try {
        const output = statSync(to)
        return input.size !== output.size || Math.abs(input.mtimeMs - output.mtimeMs) >= 1
      } catch {
        return true
      }
    }
  })
}

/** 将已安装版本的编辑器资源放入 public，供开发服务和打包后的 file:// 页面共同使用。 */
function localVditorAssets() {
  return {
    name: "vessel-local-vditor-assets",
    configResolved() {
      const require = createRequire(import.meta.url)
      const source = resolveFromRoot(require.resolve("vditor/package.json"), "../dist")
      const destination = resolveFromRoot("src/renderer/public/vendor/vditor/dist")
      mkdirSync(destination, { recursive: true })
      copyLocalAssets(source, destination)
    }
  }
}

function localFileIconAssets() {
  return {
    name: "vessel-local-file-icon-assets",
    configResolved() {
      execFileSync(process.execPath, [resolveFromRoot("scripts/prepare-file-icon-assets.cjs")], { stdio: "inherit", cwd: projectRoot })
    }
  }
}

function localMattingAssets() {
  let output: string | undefined
  return {
    name: "vessel-local-matting-assets",
    configResolved(config: { command: string; build: { outDir: string } }) {
      // Fail before packaging if the offline runtime is incomplete. Never fetch at runtime.
      execFileSync(process.execPath, [resolveFromRoot("scripts/prepare-matting-assets.cjs"), "--check"], { stdio: "inherit", cwd: projectRoot })
      if (config.command === "build") output = resolve(config.build.outDir, "vendor/imgly/1.7.0")
    },
    async closeBundle() {
      if (!output) return
      // Keep the exact IS-Net FP16 model and local runtime; gzip affects storage only, never inference settings.
      // The Worker decodes hash-named chunks before IMG.LY validates lengths and assembles the model Blob.
      const { packOfflineResources, verifyOfflineResources } = createRequire(import.meta.url)(resolveFromRoot("scripts/pack-offline-resources.cjs"))
      const source = resolveFromRoot("src/renderer/public/vendor/imgly/1.7.0")
      const resources = JSON.parse(readFileSync(resolve(source, "resources.json"), "utf8"))
      const required = new Set(["resources.json", "LICENSE.md", "ThirdPartyLicenses.json"])
      for (const key of ["/models/isnet_fp16", "/onnxruntime-web/ort-wasm-simd-threaded.wasm", "/onnxruntime-web/ort-wasm-simd-threaded.mjs"]) {
        for (const chunk of resources[key].chunks) required.add(chunk.name)
      }
      const manifest = await packOfflineResources(source, output, { format: "gzip", include: (file: string) => required.has(relative(source, file)), compress: (name: string) => /^[a-f0-9]{64}$/.test(name) })
      await verifyOfflineResources(output)
      console.log(`Matting lossless assets: ${(manifest.originalBytes / 2 ** 20).toFixed(1)} -> ${(manifest.storedBytes / 2 ** 20).toFixed(1)} MiB`)
    }
  }
}

function localOcrAssets() {
  return {
    name: "vessel-local-ocr-assets",
    configResolved() {
      const require = createRequire(import.meta.url)
      const source = resolveFromRoot(require.resolve("onnxruntime-web"), "..")
      const destination = resolveFromRoot("src/renderer/public/ocr/runtime")
      mkdirSync(destination, { recursive: true })
      for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) {
        copyLocalAssets(resolveFromRoot(source, file), resolveFromRoot(destination, file))
      }
      // Older WebGPU builds left JSEP copies in this generated directory. CPU/WASM mode never requests them.
      for (const file of ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"]) rmSync(resolveFromRoot(destination, file), { force: true })
    }
  }
}

function patchScreenShotPlugin() {
  return {
    name: "vessel-patch-screenshot-plugin",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      if (!id.includes("js-web-screen-shot")) return null
      let patched = code
      // Round white selection handles and a thin blue outline; keep original hit areas.
      patched = patched.replace("var h=o;r.fillRect(A-h/2,e-h/2,h,h),r.fillRect(A-h/2+t/2,e-h/2,h,h),r.fillRect(A-h/2+t,e-h/2,h,h),r.fillRect(A-h/2,e-h/2+n/2,h,h),r.fillRect(A-h/2+t,e-h/2+n/2,h,h),r.fillRect(A-h/2,e-h/2+n,h,h),r.fillRect(A-h/2+t/2,e-h/2+n,h,h),r.fillRect(A-h/2+t,e-h/2+n,h,h)", "r.strokeStyle=Hn.cutBoxBdColor,r.lineWidth=1,r.strokeRect(A,e,t,n),Wn(A,e,t,n).forEach(function(P){r.beginPath(),r.arc(P.x,P.y,3.5,0,2*Math.PI),r.fillStyle=\"#ffffff\",r.fill(),r.strokeStyle=\"#c7c9cc\",r.lineWidth=1,r.stroke()})")
      patched = patched.replace("setToolStatus(!0);var i=o.cutOutBoxPosition;Jn(i.startX,i.startY,i.width,i.height,A,o.borderSize,e,t,!1)", "setToolStatus(!0);var i=o.cutOutBoxPosition;Jn(i.startX,i.startY,i.width,i.height,A,o.borderSize,e,t,!0)")
      patched = patched.replace("var i=Nn.cutOutBoxPosition;Jn(i.startX,i.startY,i.width,i.height,A,Nn.borderSize,r,o,!1)", "var i=Nn.cutOutBoxPosition;Jn(i.startX,i.startY,i.width,i.height,A,Nn.borderSize,r,o,!0)")
      patched = patched.replace("Gr.selectionBorderNodes.length>0&&!Jr.toolClickStatus&&!Nn.draggingTrim&&ys(A,e,i)", "Gr.selectionBorderNodes.length>0&&!Nn.draggingTrim&&ys(A,e,i)")
      // Skip crop Move while drawing; keep Move for text (mouseInsideCropBox). On text+Move hits
      // clear borderOption so Ms()/mouseUp crop-drag cannot destroy #textInputPanel.
      patched = patched.replace(
        /if\s*\(\s*Jr\.toolClickStatus\s*&&\s*(\w+)\.option\s*===\s*lo\.Move\s*\)\s*continue\s*;/g,
        'if(Jr.toolClickStatus&&$1.option===lo.Move&&"text"!==Jr.toolName)continue;'
      )
      patched = patched.replace(
        /if\s*\(\s*Jr\.toolClickStatus\s*&&\s*(\w+)\.option\s*===\s*lo\.Move\s*&&\s*"text"\s*!==\s*Jr\.toolName\s*\)\s*continue\s*;/g,
        'if(Jr.toolClickStatus&&$1.option===lo.Move&&"text"!==Jr.toolName)continue;'
      )
      patched = patched.replace(
        "for(var r=0;r<Gr.selectionBorderNodes.length;r++){var o=Gr.selectionBorderNodes[r];if(t.rect(o.x,o.y,o.width,o.height)",
        'for(var r=0;r<Gr.selectionBorderNodes.length;r++){var o=Gr.selectionBorderNodes[r];if(Jr.toolClickStatus&&o.option===lo.Move&&"text"!==Jr.toolName)continue;if(t.rect(o.x,o.y,o.width,o.height)'
      )
      patched = patched.replace(
        /Fs\((\w+)\.index\)\s*,\s*Gr\.updateBorderOption\(\1\.option\)\s*,\s*(\w+)=!0/g,
        'Fs($1.index),Jr.toolClickStatus&&$1.option===lo.Move&&"text"===Jr.toolName?Gr.updateBorderOption(null):Gr.updateBorderOption($1.option),$2=!0'
      )
      patched = patched.replace(
        /Fs\((\w+)\.index\)\s*,\s*Gr\.updateBorderOption\(\1\.option\)\s*,\s*(\w+)\s*=\s*true/g,
        'Fs($1.index),Jr.toolClickStatus&&$1.option===lo.Move&&"text"===Jr.toolName?Gr.updateBorderOption(null):Gr.updateBorderOption($1.option),$2=true'
      )
      patched = patched.replace("!Jr.toolClickStatus||Nn.dragging?Jr.toolClickStatus&&Nn.dragging?Vs(", "!Jr.toolClickStatus||Nn.dragging?Jr.toolClickStatus&&Nn.dragging&&!Nn.draggingTrim?Vs(")
      patched = patched.replace("bs()&&(Is(t),Hs(t,n)||(Ss(),xs(),Ks(A)&&Ds(e)))", "bs()&&(Is(t),Gr.borderOption?(Ss(),xs(),Ds(e),Gr.updateBorderOption(null)):(Hs(t,n)||(Ss(),xs(),Ks(A)&&Ds(e))))")
      patched = patched.replace("Gr.tempGraphPosition.height),!Jr.toolClickStatus){var A=Nn.drawGraphPosition", "Gr.tempGraphPosition.height),(!Jr.toolClickStatus||Nn.draggingTrim)){var A=Nn.drawGraphPosition")
      patched = patched.replace("Nn.setCutOutBoxPosition(e,t,n,r)}}", "Nn.setCutOutBoxPosition(e,t,n,r);Gr.redrawCanvasElements()}}")
      patched = patched.replace("Gr.tempGraphPosition.height)){var A=Nn.drawGraphPosition", "Gr.tempGraphPosition.height),(!Jr.toolClickStatus||Nn.draggingTrim)){var A=Nn.drawGraphPosition")

      // Text tool Zs: geometric cut-box hit (mouseInsideCropBox is unreliable), allow text over
      // shapes, and always consume mousedown while text is active so Ms()/draw cannot steal the panel.
      patched = patched.replace(
        'function Zs(e,t,n){if(!Gr.mouseInsideCropBox)return!0;var r=n.textInputController,o=n.canvasContext,i=null;Gr.checkMouseInElement(e,t,function(A){i=A});var s=null!=i?Gr.getCanvasElement(i):null,a=Gr.activeElementId;if(function(A,e,t){var n=null!=e&&"text"!==e.type&&("move"===t||wr.has(t)),r=null!=A&&"text"!==A.type;return n||r}(s,null!=a?Gr.getCanvasElement(a):null,Gn.mousePointer))return!1;',
        'function Zs(e,t,n){var _b=Nn.cutOutBoxPosition;if(!(_b&&e>=_b.startX&&t>=_b.startY&&e<=_b.startX+_b.width&&t<=_b.startY+_b.height))return!0;var r=n.textInputController,o=n.canvasContext,i=null;Gr.checkMouseInElement(e,t,function(A){i=A});var s=null!=i?Gr.getCanvasElement(i):null,a=Gr.activeElementId;if(function(A,e,t){return null!=e&&"text"!==e.type&&("move"===t||wr.has(t))}(s,null!=a?Gr.getCanvasElement(a):null,Gn.mousePointer))return!1;'
      )
      patched = patched.replace(
        'function Zs(e,t,n){var _b=Nn.cutOutBoxPosition;if(!(_b&&e>=_b.startX&&t>=_b.startY&&e<=_b.startX+_b.width&&t<=_b.startY+_b.height))return!0;var r=n.textInputController,o=n.canvasContext,i=null;Gr.checkMouseInElement(e,t,function(A){i=A});var s=null!=i?Gr.getCanvasElement(i):null,a=Gr.activeElementId;if(function(A,e,t){var n=null!=e&&"text"!==e.type&&("move"===t||wr.has(t)),r=null!=A&&"text"!==A.type;return n||r}(s,null!=a?Gr.getCanvasElement(a):null,Gn.mousePointer))return!1;',
        'function Zs(e,t,n){var _b=Nn.cutOutBoxPosition;if(!(_b&&e>=_b.startX&&t>=_b.startY&&e<=_b.startX+_b.width&&t<=_b.startY+_b.height))return!0;var r=n.textInputController,o=n.canvasContext,i=null;Gr.checkMouseInElement(e,t,function(A){i=A});var s=null!=i?Gr.getCanvasElement(i):null,a=Gr.activeElementId;if(function(A,e,t){return null!=e&&"text"!==e.type&&("move"===t||wr.has(t))}(s,null!=a?Gr.getCanvasElement(a):null,Gn.mousePointer))return!1;'
      )
      patched = patched.replace(
        "function(A,e){var t=ks();return Boolean(t&&Zs(A,e,t))}",
        "function(A,e){var t=ks();if(!t)return!1;Zs(A,e,t);return!0}"
      )
      patched = patched.replace(
        "function(A,e){var t=ks();if(!t)return!1;return!Zs(A,e,t)}",
        "function(A,e){var t=ks();if(!t)return!1;Zs(A,e,t);return!0}"
      )
      patched = patched.replace(
        /function\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*\{\s*var\s+(\w+)\s*=\s*ks\(\)\s*;\s*return\s+Boolean\(\s*\3\s*&&\s*Zs\(\s*\1\s*,\s*\2\s*,\s*\3\s*\)\s*\)\s*;?\s*\}/g,
        "function($1,$2){var $3=ks();if(!$3)return!1;Zs($1,$2,$3);return!0}"
      )
      patched = patched.replace(
        /function\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*\{\s*var\s+(\w+)\s*=\s*ks\(\)\s*;\s*if\s*\(\s*!\3\s*\)\s*return\s*!1\s*;\s*return\s*!Zs\(\s*\1\s*,\s*\2\s*,\s*\3\s*\)\s*;?\s*\}/g,
        "function($1,$2){var $3=ks();if(!$3)return!1;Zs($1,$2,$3);return!0}"
      )


      // Expose plugin custom-element API for Vessel-owned text commits.
      patched = patched.replace(
        ",vs={addElement:function(e){",
        ",vs=globalThis.__vesselShotApi={addElement:function(e){"
      )
      patched = patched.replace(
        "var vs = { addElement: function(e2) {",
        "var vs = globalThis.__vesselShotApi = { addElement: function(e2) {"
      )
      // Keep Us in the comma-assignment chain — a ";" before Us= breaks ESM strict init.
      patched = patched.replace(
        "redraw:function(){Qs()}},Us=function(A,e,t){var n;null===(n=Cs())||void 0===n||n.mouseDownFn(A,e,t,Wr,vs)}",
        "redraw:function(){Qs()},saveHistory:function(){Wr()}},Us=(globalThis.__vesselShotHistory=Wr,function(A,e,t){var n;null===(n=Cs())||void 0===n||n.mouseDownFn(A,e,t,Wr,vs)})"
      )
      patched = patched.replace(
        "redraw:function(){Qs()},saveHistory:function(){Wr()}};globalThis.__vesselShotHistory=Wr;Us=function(A,e,t){var n;null===(n=Cs())||void 0===n||n.mouseDownFn(A,e,t,Wr,vs)}",
        "redraw:function(){Qs()},saveHistory:function(){Wr()}},Us=(globalThis.__vesselShotHistory=Wr,function(A,e,t){var n;null===(n=Cs())||void 0===n||n.mouseDownFn(A,e,t,Wr,vs)})"
      )
      patched = patched.replace(
        "redraw: function() {\n  Qs();\n} };",
        "redraw: function() {\n  Qs();\n  }, saveHistory: function() {\n    Wr();\n  } };\nglobalThis.__vesselShotHistory = Wr;"
      )

      return { code: patched, map: null }
    }
  }
}

/** Build universal macOS authentication and pasteboard helpers into the main output. */
function macPasswordAuthentication() {
  let output = ""
  return {
    name: "vessel-mac-password-authentication",
    configResolved(config: { build: { outDir: string } }) { output = config.build.outDir },
    generateBundle(this: { emitFile: (asset: { type: "asset"; fileName: string; source: Buffer }) => void }) {
      if (process.platform !== "darwin") return
      const temporary = mkdtempSync(resolve(tmpdir(), "vessel-auth-"))
      try {
        for (const name of ["vessel-auth", "vessel-clipboard"]) {
          const binary = resolve(temporary, name)
          execFileSync("/usr/bin/xcrun", ["clang", "-arch", "arm64", "-arch", "x86_64", "-mmacosx-version-min=11.0", "-fobjc-arc", resolveFromRoot(`native/${name}.m`), "-framework", "AppKit", "-framework", "LocalAuthentication", "-framework", "ApplicationServices", "-o", binary])
          execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", binary])
          this.emitFile({ type: "asset", fileName: name, source: readFileSync(binary) })
        }
        const electronVersion = createRequire(import.meta.url)("electron/package.json").version as string
        const headers = [resolve(dirname(process.execPath), "../include/node"), resolve(homedir(), ".electron-gyp", electronVersion, "include/node")].find(path => existsSync(resolve(path, "node_api.h")))
        if (!headers) throw new Error("Missing Node-API headers: install Node development headers or rebuild Electron native dependencies before building macOS.")
        const addon = resolve(temporary, "vessel-paste.node")
        execFileSync("/usr/bin/xcrun", ["clang", "-arch", "arm64", "-arch", "x86_64", "-mmacosx-version-min=11.0", "-fobjc-arc", "-DNAPI_VERSION=8", "-I", headers, "-bundle", "-undefined", "dynamic_lookup", resolveFromRoot("native/vessel-paste.m"), "-framework", "AppKit", "-framework", "ApplicationServices", "-o", addon])
        execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", addon])
        this.emitFile({ type: "asset", fileName: "vessel-paste.node", source: readFileSync(addon) })
      } finally { rmSync(temporary, { recursive: true, force: true }) }
    },
    closeBundle() {
      if (process.platform === "darwin") for (const name of ["vessel-auth", "vessel-clipboard"]) chmodSync(resolve(output, name), 0o755)
    }
  }
}

/** Verify the committed Rust artifact; normal app builds never need to install a compiler. */
function workspaceGraphAssets() {
  return { name: "vessel-workspace-graph-wasm", configResolved() {
    execFileSync(process.execPath, [resolveFromRoot("packages/@vessel/workspace/scripts/check-wasm.mjs")], { stdio: "inherit", cwd: projectRoot })
  } }
}

/** Ship the browser distribution on the LAN server's own origin, including Monaco workers and fonts. */
function jsonShareMonacoAssets() {
  return { name: "vessel-json-share-monaco", generateBundle(this: { emitFile: (asset: { type: "asset"; fileName: string; source: Buffer }) => void }) {
    const source = resolveFromRoot(createRequire(import.meta.url).resolve("monaco-editor/package.json"), "../min/vs")
    for (const file of readdirSync(source, { recursive: true })) {
      if (typeof file !== "string" || file.endsWith(".map")) continue
      const path = resolve(source, file)
      if (statSync(path).isFile()) this.emitFile({ type: "asset", fileName: `json-share/vs/${file.replace(/\\/g, "/")}`, source: readFileSync(path) })
    }
  } }
}

export default defineConfig(({ command }) => ({
  main: {
    plugins: [{ name: 'vessel-complete-esearch', configResolved() {
      execFileSync(process.execPath, [resolveFromRoot('scripts/prepare-esearch-full.mjs')], { cwd: projectRoot, stdio: 'inherit' })
      execFileSync(process.execPath, [resolveFromRoot('scripts/prepare-esearch-full-assets.cjs'), '--ensure'], { cwd: projectRoot, stdio: 'inherit' })
    } }, workspaceGraphAssets(), macPasswordAuthentication(), jsonShareMonacoAssets()],
    root: projectRoot,
    esbuild: runtimeEsbuildOptions,
    // Workspace 包导出 TS 源码，必须编译进产物，不能留给 Electron require。
    build: {
      minify: command === "build" ? "esbuild" : false,
      rollupOptions: { input: { index: resolveFromRoot("src/main/index.ts"), "code-diagnostics-worker": resolveFromRoot("src/main/diagnostics/code-diagnostics-worker.ts"), "workspace-graph-worker": resolveFromRoot("src/main/workspace/graph-worker.ts"), "json-share/client": resolveFromRoot("src/renderer/src/pages/debug/json/share-client.ts") } },
      externalizeDeps: { exclude: ["@vessel/obsidian", "@vessel/utils", "@vessel/react-router", "@vessel/sync", "@vessel/type"] }
    },
    resolve: {
      alias: {
        "@vessel/workspace": resolveFromRoot("packages/@vessel/workspace/src/index.ts"),
        "@resources": resolveFromRoot("resources"),
        "#vessel-clipper": resolveFromRoot("packages/@vessel/clipper/src"),
        "#vessel-obsidian": resolveFromRoot("packages/@vessel/obsidian/src"),
        "#vessel-react-router": resolveFromRoot("packages/@vessel/react-router/src"),
        "#vessel-sync": resolveFromRoot("packages/@vessel/sync/src"),
        "#vessel-type": resolveFromRoot("packages/@vessel/type/src"),
        "#vessel-utils": resolveFromRoot("packages/@vessel/utils/src"),
        "@vessel/sync": resolveFromRoot("packages/@vessel/sync/src/index.ts"),
        "@main": resolveFromRoot("src/main")
      }
    }
  },
  preload: {
    root: projectRoot,
    // 与 main 共用跨上下文安全的压缩规则；serve 仍不压缩，IPC 导出名称保持原样。
    esbuild: runtimeEsbuildOptions,
    build: {
      minify: command === "build" ? "esbuild" : false,
      rollupOptions: { input: { index: resolveFromRoot("src/preload/index.ts"), clipboard: resolveFromRoot("src/preload/clipboard.ts"), "browser-guest": resolveFromRoot("src/preload/browser-guest.ts"), "browser-devtools": resolveFromRoot("src/preload/browser-devtools.ts") } },
      externalizeDeps: { exclude: ["@electron-toolkit/preload", "@vessel/obsidian", "@vessel/utils", "@vessel/react-router", "@vessel/sync", "@vessel/type"] }
    },
    resolve: {
      alias: {
        "@vessel/workspace": resolveFromRoot("packages/@vessel/workspace/src/index.ts"),
        "@resources": resolveFromRoot("resources"),
        "#vessel-clipper": resolveFromRoot("packages/@vessel/clipper/src"),
        "#vessel-obsidian": resolveFromRoot("packages/@vessel/obsidian/src"),
        "#vessel-react-router": resolveFromRoot("packages/@vessel/react-router/src"),
        "#vessel-sync": resolveFromRoot("packages/@vessel/sync/src"),
        "#vessel-type": resolveFromRoot("packages/@vessel/type/src"),
        "#vessel-utils": resolveFromRoot("packages/@vessel/utils/src"),
        "@vessel/sync": resolveFromRoot("packages/@vessel/sync/src/index.ts"),
        "@main": resolveFromRoot("src/main"),
        "@preload": resolveFromRoot("src/preload")
      }
    }
  },
  renderer: {
    root: resolveFromRoot("src/renderer"),
    define: {
      "process.env.IS_PREACT": JSON.stringify("false"),
      "import.meta.env.VESSEL_PACKED_MATTING": JSON.stringify(command === "build")
    },
    worker: { format: "es" },
    optimizeDeps: { exclude: ["wasm-onlyoffice-sdk", "@vessel/obsidian"] },
    build: { minify: "esbuild", reportCompressedSize: false, rollupOptions: { input: { index: resolveFromRoot("src/renderer/index.html"), office: resolveFromRoot("src/renderer/office.html"), clipboard: resolveFromRoot("src/renderer/clipboard.html") } } },
    resolve: {
      dedupe: ["react", "react-dom"],
      alias: [
        // Resolve offline assets before the package export map, preserving ?raw.
        { find: /^plyr\/dist\/(plyr\.min\.js|plyr\.svg)(?=\?|$)/, replacement: resolveFromRoot(createRequire(import.meta.url).resolve("plyr"), "../$1") },
        // IMG.LY runs on CPU and supplies its own wasm URLs; the WASM-only build avoids shipping an unused 23MB JSEP/WebGPU wasm.
        { find: /^onnxruntime-web(\/webgpu)?$/, replacement: "onnxruntime-web/wasm" },
        { find: /^@vessel\/obsidian\/callouts\/style\.css/, replacement: resolveFromRoot("packages/@vessel/obsidian/src/callouts/style.css") },
      { find: /^@vessel\/obsidian$/, replacement: resolveFromRoot("packages/@vessel/obsidian/src/index.ts") },
        ...Object.entries({
        "@vessel/workspace": resolveFromRoot("packages/@vessel/workspace/src/index.ts"),
        "@resources": resolveFromRoot("resources"),
        "#vessel-clipper": resolveFromRoot("packages/@vessel/clipper/src"),
        "#vessel-obsidian": resolveFromRoot("packages/@vessel/obsidian/src"),
        "#vessel-react-router": resolveFromRoot("packages/@vessel/react-router/src"),
        "#vessel-sync": resolveFromRoot("packages/@vessel/sync/src"),
        "#vessel-type": resolveFromRoot("packages/@vessel/type/src"),
        "#vessel-utils": resolveFromRoot("packages/@vessel/utils/src"),
        moment: momentCommonJS,
        "@renderer": resolveFromRoot("src/renderer/src"),
        "@": resolveFromRoot("src/renderer/src")
        }).map(([find, replacement]) => ({ find, replacement }))
      ]
    },
    plugins: [originalGitGraphPlugin(projectRoot), guestScriptPlugin(projectRoot), localMattingAssets(), localOcrAssets(), localVditorAssets(), localFileIconAssets(), patchScreenShotPlugin(), react(), svgr()]
  }
}))
