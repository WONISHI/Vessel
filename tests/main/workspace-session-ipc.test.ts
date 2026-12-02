import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it, vi } from "vitest"
import { registerDataClient, switchDataDomain } from "@main/database/data-domain"
import { WelcomeModule } from "@main/modules/welcome/index.module"
import { drainWorkspaceSessionWrites } from "@main/modules/welcome/workspace-sessions"

type Handler = (event: { sender: { id: number } }, ...args: unknown[]) => Promise<unknown>
const mock = vi.hoisted(() => ({ directory: "", handlers: new Map<string, Handler>() }))
vi.mock("electron", () => ({
  app: { getPath: () => mock.directory, getVersion: () => "1.0.0", getLocale: () => "zh-CN", getName: () => "Vessel", isPackaged: false },
  ipcMain: { handle: (name: string, handler: Handler) => mock.handlers.set(name, handler), removeHandler: (name: string) => mock.handlers.delete(name) },
  BrowserWindow: {}, dialog: {}, screen: {}
}))

it("restores and saves a remote workspace session directly while preserving the local session", async () => {
  mock.directory = mkdtempSync(join(tmpdir(), "vessel-workspace-session-ipc-"))
  const welcome = new WelcomeModule()
  welcome.activate()
  const event = { sender: { id: 7 } }
  registerDataClient(event.sender.id)
  const get = mock.handlers.get("workspace-session:get")!
  const set = mock.handlers.get("workspace-session:set")!
  const key = "workspace-tabs:notes"
  const local = { files: [{ name: "local.md", path: "/notes/local.md" }], active: "/notes/local.md", expanded: [] }
  const remote = { files: [{ name: "remote.md", path: "/notes/remote.md" }], active: "/notes/remote.md", expanded: [] }
  const readState = vi.fn().mockResolvedValue(remote)
  const writeState = vi.fn().mockResolvedValue(undefined)
  const run = vi.fn().mockRejectedValue(new Error("full database snapshot unavailable"))
  try {
    await set(event, key, local)
    await switchDataDomain({ readState, writeState, run, close: async () => {} })
    expect(await get(event, key)).toEqual(remote)
    expect(readState).toHaveBeenCalledExactlyOnceWith(key)
    const empty = { files: [], active: "", expanded: [] }
    await set(event, key, empty)
    expect(writeState).toHaveBeenCalledExactlyOnceWith(key, empty)
    readState.mockResolvedValueOnce(empty)
    expect(await get(event, key)).toEqual(empty)
    expect(run).not.toHaveBeenCalled()
    await switchDataDomain()
    expect(await get(event, key)).toEqual(local)
  } finally {
    await switchDataDomain()
    await drainWorkspaceSessionWrites()
    welcome.dispose()
    rmSync(mock.directory, { recursive: true, force: true })
  }
})
