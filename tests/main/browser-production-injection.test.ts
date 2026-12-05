import { resolve } from "node:path"
import { runInNewContext } from "node:vm"
import { JSDOM } from "jsdom"
import { build, loadConfigFromFile } from "vite"
import { expect, it, vi } from "vitest"

const root = process.cwd()
const config = loadConfigFromFile({ command: "build", mode: "production" }, resolve(root, "electron.vite.config.ts"), root, "silent")
async function productionBundle(section: "main" | "preload", entry: string) {
  const settings = (await config)!.config as Record<string, any>
  // Exercise the actual production minifier options, not Vitest's unminified source transform.
  const result = await build({ configFile: false, publicDir: false, root, logLevel: "silent",
    esbuild: settings[section].esbuild,
    build: { write: false, minify: settings[section].build.minify, target: "chrome120",
      lib: { entry: resolve(root, entry), formats: ["cjs"] }, rollupOptions: { external: ["electron"] } }
  })
  const output = (Array.isArray(result) ? result[0] : result).output.find(item => item.type === "chunk" && item.isEntry)
  if (!output || output.type !== "chunk") throw new Error("Production injection fixture missing")
  return output.code
}
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve() }

it("boots the production HTTP preload across isolated worlds and shows saved accounts on field focus", async () => {
  const code = await productionBundle("preload", "src/preload/browser-guest.ts")
  const dom = new JSDOM('<form><div class="el-select"><input role="combobox" readonly value="平台"></div><input autocomplete="username" placeholder="请输入账号"><input type="password" placeholder="请输入密码"></form>', {
    url: "http://localhost:9523/login", runScripts: "outside-only", pretendToBeVisual: true
  })
  const window = dom.window
  const handlers = new Map<string, (...args: any[]) => void>()
  const invoke = vi.fn(async () => [{ id: "fixture-id", username: "fixture-account" }])
  const send = vi.fn()
  let shadow: ShadowRoot | undefined
  const attach = window.Element.prototype.attachShadow
  window.Element.prototype.attachShadow = function (options) { shadow = attach.call(this, options) as unknown as ShadowRoot; return shadow }
  Object.defineProperty(window.navigator, "userAgentData", { configurable: true, value: Object.create({
    getHighEntropyValues: async () => ({ platform: "fixture" })
  }) })
  for (const input of window.document.querySelectorAll("input")) Object.defineProperty(input, "getClientRects", { value: () => [{}] })
  const electron = {
    contextBridge: {
      // Electron serializes the function; its preload closure and esbuild helpers are absent in the page world.
      executeInMainWorld: ({ func, args = [] }: { func: (...args: any[]) => any; args?: unknown[] }) => runInNewContext(`(${func.toString()})(...args)`, {
        window, document: window.document, navigator: window.navigator, args,
        setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window)
      }),
      exposeInMainWorld: (name: string, value: unknown) => { (window as unknown as Record<string, unknown>)[name] = value }
    },
    ipcRenderer: { on: (name: string, callback: (...args: any[]) => void) => handlers.set(name, callback), invoke, send, sendToHost: vi.fn(), sendSync: vi.fn(() => true) }
  }
  try {
    runInNewContext(code, {
      window, document: window.document, location: window.location, navigator: window.navigator,
      HTMLInputElement: window.HTMLInputElement, HTMLFormElement: window.HTMLFormElement, HTMLAnchorElement: window.HTMLAnchorElement,
      HTMLElement: window.HTMLElement, Element: window.Element, Event: window.Event, URL: window.URL,
      getComputedStyle: window.getComputedStyle.bind(window),
      setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window),
      process: { versions: { chrome: "120.0.0.0" }, argv: [] },
      require: (name: string) => { if (name !== "electron") throw new Error("Unexpected preload dependency"); return electron }
    })
    window.document.dispatchEvent(new window.Event("DOMContentLoaded"))
    await flush()
    expect(window.eval('$bg("rgba(22, 163, 74, 0.5)")')).toMatchObject({
      hex: "#16A34A", hex8: "#16A34A80", rgba: "rgba(22, 163, 74, 0.5)",
      channels: { r: 22, g: 163, b: 74, a: 0.5 }, opacity: "50%"
    })
    expect(window.eval('$bg("#abc")').rgb).toBe("rgb(170, 187, 204)")
    expect(() => window.eval('$bg("invalid")')).toThrow(/\$bg/)
    expect(handlers.has("vault:fill")).toBe(true)
    expect(invoke).toHaveBeenCalledWith("vault:suggest")
    const username = window.document.querySelector<HTMLInputElement>('[autocomplete="username"]')!
    username.focus()
    await flush()
    expect(shadow?.host.isConnected).toBe(true)
    expect(shadow?.textContent).toContain("fixture-account")
    const first = shadow
    window.document.querySelector<HTMLInputElement>('[type="password"]')!.focus()
    await flush()
    expect(first?.host.isConnected).toBe(false)
    expect(shadow?.host.isConnected).toBe(true)
    expect(shadow?.textContent).toContain("fixture-account")
    expect(send).not.toHaveBeenCalled() // Focusing alone never releases a password.
  } finally { dom.window.close() }
}, 20000)

it("keeps the production main-process extension shim self-contained when serialized", async () => {
  const code = await productionBundle("main", "src/main/browser/extensions/extension-api-shim.ts")
  const exports: Record<string, any> = {}
  runInNewContext(code, { exports, module: { exports } })
  const page = { chrome: { runtime: { id: "fixture-extension", getManifest: () => ({ name: "Fixture", version: "1" }) } } } as any
  runInNewContext(`(${exports.installExtensionApiShim.toString()})()`, page)
  expect(await page.chrome.management.getSelf()).toMatchObject({ id: "fixture-extension", name: "Fixture" })
  expect(page.chrome.proxy.settings.get).toBeTypeOf("function")
}, 20000)
