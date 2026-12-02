import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it, vi } from "vitest"
import { defaultSettings } from "@vessel/utils"
const mock = vi.hoisted(() => ({ directory: "" }))
vi.mock("electron", () => ({ app: { getPath: () => mock.directory, once: vi.fn(), getVersion: () => "1" }, safeStorage: { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(text), decryptString: (text: Buffer) => text.toString() } }))
it("migrates, validates and persists editor typography independently from interface typography", async () => {
  mock.directory = await mkdtemp(join(tmpdir(), "vessel-editor-font-"))
  const { editorFont: _font, editorFontSize: _size, editorTheme: _theme, ...old } = defaultSettings
  try {
    await writeFile(join(mock.directory, "settings.json"), JSON.stringify({ settings: old, profiles: {} }))
    const { registerSettings } = await import("@main/settings/settings")
    const handlers = new Map<string, (...args: any[]) => any>()
    registerSettings({ ipc: { handle: (name: string, handler: (...args: any[]) => any) => handlers.set(name, handler) }, once: vi.fn(), send: vi.fn() } as any)
    const current = handlers.get("settings:get")!()
    expect(current).toMatchObject({ editorFont: "Menlo", editorFontSize: 12, editorTheme: "system", browserErrorAlertsEnabled: false })
    const save = (patch: object) => handlers.get("settings:save")!(null, { ...current, ...patch })
    await expect(save({ browserErrorAlertsEnabled: "true" })).rejects.toThrow("网页错误提醒")
    await save({ browserErrorAlertsEnabled: true })
    expect(handlers.get("settings:get")!().browserErrorAlertsEnabled).toBe(true)
    for (const editorFontSize of [9, 33, 12.5, NaN]) await expect(save({ editorFontSize })).rejects.toThrow("编辑器字体大小")
    await expect(save({ editorFont: "invalid" })).rejects.toThrow("编辑器字体无效")
    await expect(save({ editorTheme: "invalid" })).rejects.toThrow("代码编辑器主题无效")
    for (const editorTheme of ["vessel-github", "vessel-github-light", "vessel-github-dark", "vessel-github-dimmed"]) {
      await save({ editorTheme })
      expect(handlers.get("settings:get")!().editorTheme).toBe(editorTheme)
    }
    await save({ editorFont: "JetBrains Mono", editorFontSize: 22, editorTheme: "vessel-nord-light" })
    expect(JSON.parse(await readFile(join(mock.directory, "settings.json"), "utf8")).settings).toMatchObject({ editorFont: "JetBrains Mono", editorFontSize: 22, editorTheme: "vessel-nord-light", font: old.font, fontSize: old.fontSize })
  } finally { await rm(mock.directory, { recursive: true, force: true }) }
})
