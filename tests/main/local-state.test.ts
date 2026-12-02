import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { expect, it, vi } from "vitest"
import { LocalStateStore } from "@main/settings/local-state"

vi.mock("electron", () => ({ app: {}, ipcMain: {} }))

it("drains pending project writes in order and keeps the list and selection after reopening", async () => {
  const directory = await mkdtemp(join(tmpdir(), "vessel-local-state-"))
  const file = join(directory, "local-state.json")
  try {
    const store = new LocalStateStore(file)
    const first = { name: "First", path: "/first" }
    const current = { name: "Current", path: "/current" }
    void store.set("resource-open-projects", [first, current])
    void store.set("resource-current-project", first)
    const latest = store.set("resource-current-project", current)
    expect(store.drain()).toBe(latest)
    await store.drain()
    expect(store.drain()).toBeNull()
    const restored = new LocalStateStore(file)
    expect(await restored.get("resource-open-projects")).toEqual([first, current])
    expect(await restored.get("resource-current-project")).toEqual(current)
  } finally { await rm(directory, { recursive: true, force: true }) }
})
