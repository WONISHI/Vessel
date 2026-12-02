import { expect, it, vi } from "vitest"
const attach = vi.hoisted(() => vi.fn())
vi.mock("@main/vault/service", () => ({ attachVaultGuest: attach }))
vi.mock("@main/browser/browser-private", () => ({ registerBrowserPrivate: vi.fn(), isPrivateBrowserPartition: () => false, isPrivateBrowserSession: () => true }))
vi.mock("@main/browser/browser-quick-controls", () => ({ registerBrowserQuickControls: vi.fn() }))
vi.mock("@main/browser/browser-wheel-zoom", () => ({ registerBrowserWheelZoom: vi.fn() }))
vi.mock("@main/browser/browser-tools", () => ({ registerBrowserTools: vi.fn() }))
vi.mock("@main/browser/browser-extensions", () => ({ registerBrowserExtensions: vi.fn() }))
vi.mock("@main/browser/browser-proxy", () => ({ registerBrowserProxy: vi.fn() }))
vi.mock("@main/browser/browser-devtools", () => ({ registerBrowserDevtools: vi.fn() }))
vi.mock("@main/settings/settings", () => ({ shouldMonitorNavigation: () => false }))
vi.mock("electron", () => ({ session: { fromPartition: vi.fn() } }))
import { secureBrowserGuests } from "@main/browser/browser-security"
it("attaches private guests to the vault in read-only autofill mode", () => {
  const events = new Map<string, (...args: any[]) => void>()
  const host = { on: (name: string, handler: any) => events.set(name, handler), once: vi.fn(), ipc: { handle: vi.fn() } }
  secureBrowserGuests(host as any)
  const guest = { id: 2, session: { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() }, on: vi.fn(), once: vi.fn(), ipc: { on: vi.fn() }, setWindowOpenHandler: vi.fn() }
  events.get("did-attach-webview")!({}, guest)
  expect(attach).toHaveBeenCalledWith(guest, host, true)
})
