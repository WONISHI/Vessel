import { app, ipcMain, type IpcMainInvokeEvent } from "electron"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

/** Keys the renderer may keep in the main process. Device-local on purpose: unlike app state it never goes through the data domain. */
export const LOCAL_STATE_KEYS = ["resource-open-projects", "vessel:git-repositories", "vessel:git-current-repo"] as const
const MAX_VALUE_BYTES = 1024 * 1024

/** A small JSON file in userData, written atomically; reads are served from memory after the first load. */
export class LocalStateStore {
  private values?: Record<string, unknown>
  private queue: Promise<void> = Promise.resolve()
  constructor(private file: string) {}

  private async load(): Promise<Record<string, unknown>> {
    if (this.values) return this.values
    try {
      const parsed: unknown = JSON.parse(await readFile(this.file, "utf8"))
      this.values = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
    } catch { this.values = {} }
    return this.values
  }
  async get(key: string): Promise<unknown> { return (await this.load())[key] ?? null }
  async set(key: string, value: unknown): Promise<void> {
    const values = await this.load()
    if (value === null || value === undefined) delete values[key]
    else values[key] = value
    const snapshot = JSON.stringify(values)
    // Serialise writes so a slower earlier write can never land after a later one.
    this.queue = this.queue.catch(() => {}).then(async () => {
      await mkdir(dirname(this.file), { recursive: true })
      const temp = `${this.file}.tmp`
      await writeFile(temp, snapshot, { mode: 0o600 })
      await rename(temp, this.file)
    })
    await this.queue
  }
}

export function registerLocalState(file = join(app.getPath("userData"), "state", "local-state.json")) {
  const store = new LocalStateStore(file)
  const authorize = (event: IpcMainInvokeEvent, key: unknown): string => {
    if (event.sender.getType() !== "window" || event.senderFrame !== event.sender.mainFrame) throw new Error("本地状态来源无效")
    if (typeof key !== "string" || !(LOCAL_STATE_KEYS as readonly string[]).includes(key)) throw new Error("不支持的本地状态")
    return key
  }
  ipcMain.handle("local-state:get", (event, key: unknown) => store.get(authorize(event, key)))
  ipcMain.handle("local-state:set", (event, key: unknown, value: unknown) => {
    const name = authorize(event, key)
    if (value !== null && value !== undefined && Buffer.byteLength(JSON.stringify(value)) > MAX_VALUE_BYTES) throw new Error("本地状态过大")
    return store.set(name, value)
  })
}
