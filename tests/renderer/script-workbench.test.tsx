import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ScriptWorkbench } from "@/pages/postman/components/script-workbench"
import type { ApiRequestRecord, ApiScriptEvent } from "@vessel/type"

vi.mock("@/pages/postman/components/code-editor", () => ({
  ApiCodeEditor: ({ value, onChange, ariaLabel }: { value: string; onChange?: (value: string) => void; ariaLabel: string }) => <textarea aria-label={ariaLabel} value={value} onChange={(event) => onChange?.(event.target.value)} />
}))
let listener: (event: ApiScriptEvent) => void = () => {}
const runScript = vi.fn()
const cancelScript = vi.fn().mockResolvedValue(undefined)
const saveScript = vi.fn(async (record) => ({ ...record, sortOrder: 0, updatedAt: 1 }))
beforeEach(() => {
  vi.stubGlobal("electronAPI", { apiClient: { runScript, cancelScript, saveScript, onScriptEvent: (callback: typeof listener) => { listener = callback; return () => {} } } })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); runScript.mockReset(); cancelScript.mockClear(); saveScript.mockClear() })

const props = { requests: [] as ApiRequestRecord[], envVariables: { base: "https://h" }, onSaved: vi.fn(), onEnvUpdates: vi.fn(), onClose: vi.fn() }

it("runs the script with the active environment and shows logs and requests as they stream in", async () => {
  let finish: (value: unknown) => void = () => {}
  runScript.mockImplementation((id: string) => new Promise((resolve) => {
    finish = resolve
    setTimeout(() => {
      listener({ runId: id, type: "log", level: "log", text: "hello 42" })
      listener({ runId: id, type: "call", call: { requestId: "a", name: "用户列表", method: "GET", url: "https://h/users", status: 200, durationMs: 12, passed: true } })
    }, 0)
  }))
  const onEnvUpdates = vi.fn()
  render(<ScriptWorkbench {...props} script={null} onEnvUpdates={onEnvUpdates} />)
  fireEvent.change(screen.getByLabelText("脚本编辑器"), { target: { value: "console.log('hello', 42)" } })
  fireEvent.click(screen.getByRole("button", { name: /运行/ }))
  expect(runScript).toHaveBeenCalledWith(expect.any(String), { code: "console.log('hello', 42)", envVariables: { base: "https://h" } })
  expect(await screen.findByText("hello 42")).toBeTruthy()
  expect(screen.getByRole("button", { name: /停止/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("tab", { name: /请求 \(1\)/ }))
  expect(screen.getByText("200")).toBeTruthy()
  finish({ ok: true, cancelled: false, durationMs: 30, calls: [], envUpdates: { token: "T" } })
  await waitFor(() => expect(onEnvUpdates).toHaveBeenCalledWith({ token: "T" }))
  expect(screen.getByRole("status").textContent).toContain("完成")
})

it("shows a failure and lets a running script be stopped", async () => {
  runScript.mockResolvedValueOnce({ ok: false, error: "找不到接口「x」", cancelled: false, durationMs: 3, calls: [], envUpdates: {} })
  render(<ScriptWorkbench {...props} script={null} />)
  fireEvent.click(screen.getByRole("button", { name: /运行/ }))
  expect((await screen.findByRole("alert")).textContent).toContain("找不到接口")
  runScript.mockImplementationOnce(() => new Promise(() => {}))
  fireEvent.click(screen.getByRole("button", { name: /运行/ }))
  fireEvent.click(await screen.findByRole("button", { name: /停止/ }))
  expect(cancelScript).toHaveBeenCalledWith(expect.any(String))
})

it("saves under the edited name and tracks unsaved changes", async () => {
  const onSaved = vi.fn()
  render(<ScriptWorkbench {...props} onSaved={onSaved} script={{ id: "s1", name: "旧名", code: "a", updatedAt: 0 }} />)
  expect(screen.queryByText("未保存")).toBeNull()
  fireEvent.change(screen.getByLabelText("脚本名称"), { target: { value: "新名" } })
  expect(screen.getByText("未保存")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /保存/ }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "s1", name: "新名", code: "a" })))
  await waitFor(() => expect(screen.queryByText("未保存")).toBeNull())
})
