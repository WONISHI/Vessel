import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { afterAll, expect, it, vi } from "vitest"

const dir = vi.hoisted(() => ({ path: "" }))
vi.mock("electron", () => ({ app: { getPath: () => dir.path, getVersion: () => "1.0.0", getLocale: () => "zh-CN", getName: () => "Vessel", isPackaged: false } }))
dir.path = mkdtempSync(join(tmpdir(), "vessel-sessions-"))
afterAll(() => rmSync(dir.path, { recursive: true, force: true }))

it("trims old startup sessions but keeps the current, the newest, recent ones and those that opened workspaces", async () => {
  const { AppDatabase } = await import("@main/modules/welcome/database/index.database")
  const database = new AppDatabase()
  const raw = new Database(join(dir.path, "vessel.db"))
  const device = (raw.prepare("SELECT id FROM devices LIMIT 1").get() as { id: string }).id
  const insert = raw.prepare("INSERT INTO app_sessions (id, device_id, started_at, app_version, electron_version, node_version, platform, arch) VALUES (?, ?, ?, '1', '1', '1', 'x', 'x')")
  const day = 86_400_000
  for (let index = 0; index < 120; index++) insert.run(`old-${index}`, device, new Date(Date.now() - (60 + index) * day).toISOString())
  insert.run("recent", device, new Date(Date.now() - 2 * day).toISOString())
  raw.prepare("INSERT INTO workspaces (name, path, normalized_path, first_opened_at, last_opened_at, last_device_id, created_at, updated_at) VALUES ('w', '/w', '/w', 'x', 'x', ?, 'x', 'x')").run(device)
  raw.prepare("INSERT INTO workspace_open_records (workspace_id, device_id, session_id, path, opened_at, app_version, electron_version, platform, arch) VALUES (1, ?, 'old-119', '/w', 'x', '1', '1', 'x', 'x')").run(device)
  const before = (raw.prepare("SELECT COUNT(*) n FROM app_sessions").get() as { n: number }).n
  const removed = database.pruneOldSessions()
  const ids = new Set((raw.prepare("SELECT id FROM app_sessions").all() as { id: string }[]).map(row => row.id))
  expect(removed).toBe(before - ids.size)
  expect(ids.has("recent")).toBe(true)
  expect(ids.has("old-119")).toBe(true)
  expect(ids.has("old-0")).toBe(true)
  expect(ids.has("old-100")).toBe(false)
  expect(ids.size).toBeLessThanOrEqual(53)
  raw.close()
  database.close()
})
