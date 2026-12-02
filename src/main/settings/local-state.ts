import { app, ipcMain, type IpcMainInvokeEvent } from "electron"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

/** Keys the renderer may keep in the main process. Device-local on purpose: unlike app state it never goes through the data domain. */
export const LOCAL_STATE_KEYS = ["browser-private-tabs", "browser-devtools-dock", "resource-open-projects", "resource-current-project", "vessel:git-repositories", "vessel:git-current-repo"] as const
const MAX_VALUE_BYTES = 1024 * 1024

/** A small JSON file in userData, written atomically; reads are served from memory after the first load. */
export class LocalStateStore {
  private values?: Promise<Record<string, unknown>>
  private queue?: Promise<void>
  constructor(private file: string) {}

  private load(): Promise<Record<string, unknown>> {
    this.values ??= readFile(this.file, "utf8").then(text => {
      const parsed: unknown = JSON.parse(text)
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
    }).catch(() => ({}))
    return this.values
  }
  async get(key: string): Promise<unknown> {
    await this.queue?.catch(() => {})
    return (await this.load())[key] ?? null
  }
  set(key: string, value: unknown): Promise<void> {
    // Serialise writes so a slower earlier write can never land after a later one.
    const write = (this.queue?.catch(() => {}) ?? Promise.resolve()).then(async () => {
      const values = { ...await this.load() }
      if (value === null || value === undefined) delete values[key]
      else values[key] = value
      await mkdir(dirname(this.file), { recursive: true })
      const temp = `${this.file}.tmp`
      await writeFile(temp, JSON.stringify(values), { mode: 0o600 })
      await rename(temp, this.file)
      this.values = Promise.resolve(values)
    })
    this.queue = write
    void write.finally(() => { if (this.queue === write) this.queue = undefined }).catch(() => {})
    return write
  }
  drain(): Promise<void> | null { return this.queue ?? null }
}

let localState: LocalStateStore | undefined
export function drainLocalStateWrites() { return localState?.drain() ?? null }

export function registerLocalState(file = join(app.getPath("userData"), "state", "local-state.json")) {
  const store = localState = new LocalStateStore(file)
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
