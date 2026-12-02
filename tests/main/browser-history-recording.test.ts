import { EventEmitter } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it, vi } from "vitest"

const mock = vi.hoisted(() => ({ directory: "", target: undefined as unknown, regular: {}, private: {}, close: undefined as (() => void) | undefined }))
vi.mock("electron", () => ({
  app: { getPath: () => mock.directory, once: (_name: string, callback: () => void) => { mock.close = callback } },
  session: { fromPartition: () => mock.regular },
  webContents: { fromId: () => mock.target },
  BrowserWindow: { getAllWindows: () => [] }, dialog: {}, shell: {}
}))
vi.mock("@main/browser/browser-private", () => ({ isPrivateBrowserSession: (_host: unknown, session: unknown) => session === mock.private }))
vi.mock("@main/browser/browser-downloads", () => ({ registerBrowserDownloads: vi.fn(), notifyBrowserFileSaved: vi.fn() }))

import { registerBrowserTools } from "@main/browser/browser-tools"

it("persists a confirmed favicon before or after the visit, without recording declared or private icons", async () => {
  mock.directory = await mkdtemp(join(tmpdir(), "vessel-history-icons-"))
  vi.useFakeTimers()
  type Handler = (event: object, ...args: unknown[]) => Promise<unknown>
  const handlers = new Map<string, Handler>()
  const host = Object.assign(new EventEmitter(), { ipc: { handle: (name: string, callback: Handler) => handlers.set(name, callback) } })
  registerBrowserTools(host as never)
  const list = () => handlers.get("browser:history:list")!({})
  const save = (url: string, icon: string) => handlers.get("browser:history:favicon")!({}, 1, url, icon)
  const first = "https://example.test/first"
  const second = "https://example.test/second"
  const svg = "data:image/svg+xml,%3Csvg%2F%3E"
  const png = "https://cdn.test/icon.png"
  let url = first
  const view = Object.assign(new EventEmitter(), { hostWebContents: host, session: mock.regular, isDestroyed: () => false, getURL: () => url, getTitle: () => "Page" })
  mock.target = view
  host.emit("did-attach-webview", {}, view)
  try {
    view.emit("did-stop-loading")
    view.emit("page-favicon-updated", {}, ["https://blocked.test/icon.png"])
    await save(first, svg)
    await vi.advanceTimersByTimeAsync(500)
    expect(await list()).toEqual([expect.objectContaining({ url: first, favicon: svg })])

    url = second
    view.emit("did-start-navigation", {}, second, false, true)
    view.emit("did-stop-loading")
    await vi.advanceTimersByTimeAsync(500)
    await save(first, png)
    expect(await list()).toContainEqual(expect.objectContaining({ url: second, favicon: null }))
    await save(second, png)
    expect(await list()).toContainEqual(expect.objectContaining({ url: second, favicon: png }))

    const privateView = Object.assign(new EventEmitter(), { hostWebContents: host, session: mock.private, getURL: () => second })
    mock.target = privateView
    host.emit("did-attach-webview", {}, privateView)
    await save(second, svg)
    expect(await list()).toContainEqual(expect.objectContaining({ url: second, favicon: png }))
  } finally {
    view.emit("destroyed")
    mock.close?.()
    vi.useRealTimers()
    await rm(mock.directory, { recursive: true, force: true })
  }
})
