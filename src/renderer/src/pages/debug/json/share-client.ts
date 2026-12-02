import type * as Monaco from "monaco-editor"
import { jsonizeJsonInput, parseJsonInput } from "./parse-json-input"

type AmdLoader = { config(options: { paths: Record<string, string> }): void; (modules: string[], ready: () => void, error: (reason: unknown) => void): void }
// The standalone browser page loads AMD require; Vessel's ambient Node require type does not apply here.
const host = window as unknown as Window & { require?: AmdLoader; monaco?: typeof Monaco }
const route = document.querySelector<HTMLElement>("[data-share-route]")!.dataset.shareRoute!
const status = document.getElementById("status")!
const fallback = document.getElementById("fallback")!
const buttons = ["format", "jsonize", "copy"].map(id => document.getElementById(id) as HTMLButtonElement)
let value = ""
let editor: Monaco.editor.IStandaloneCodeEditor | undefined

/** Report action feedback without interpreting the shared JSON as markup. */
function message(text: string, error = false): void {
  status.textContent = text
  status.dataset.error = String(error)
}

/** Keep transformations local to this visitor and retain the original server snapshot. */
function transform(jsonize: boolean): void {
  try {
    value = JSON.stringify(jsonize ? jsonizeJsonInput(value) : parseJsonInput(value), null, 2)
    editor?.setValue(value)
    fallback.textContent = value
    message(jsonize ? "已 JSON 化 · 仅在当前页面生效" : "已格式化 · 仅在当前页面生效")
  } catch (error) { message(`处理失败：${String(error)}`, true) }
}

/** HTTP LAN origins lack the Clipboard API, so retain a user-gesture copy fallback. */
async function copy(): Promise<void> {
  try {
    if (window.isSecureContext && navigator.clipboard?.writeText) await navigator.clipboard.writeText(value)
    else {
      const input = document.createElement("textarea")
      input.value = value
      input.style.cssText = "position:fixed;left:-9999px;top:0"
      input.setAttribute("readonly", "")
      document.body.append(input)
      try {
        input.select()
        if (!document.execCommand("copy")) throw new Error("请选中内容后手动复制")
      } finally { input.remove(); buttons[2].focus() }
    }
    message("已复制")
    buttons[2].textContent = "✓ 已复制"
    window.setTimeout(() => { buttons[2].textContent = "复制内容" }, 1500)
  } catch (error) { message(`复制失败：${String(error)}`, true) }
}

buttons[0].addEventListener("click", () => transform(false))
buttons[1].addEventListener("click", () => transform(true))
buttons[2].addEventListener("click", () => { void copy() })

/** Load the snapshot and the same-origin offline Monaco distribution independently. */
async function start(): Promise<void> {
  try {
    const response = await fetch(`${route}/data.json`, { cache: "no-store" })
    if (!response.ok) throw new Error("分享已结束或无法读取")
    value = await response.text()
    fallback.textContent = value
    fallback.hidden = false
    buttons.forEach(button => { button.disabled = false })
    if (!host.require) throw new Error("编辑器资源未能加载")
    host.require.config({ paths: { vs: `${route}/vs` } })
    host.require(["vs/editor/editor.main"], () => {
      try {
        editor = host.monaco!.editor.create(document.getElementById("editor")!, {
          value, language: "json", readOnly: true, automaticLayout: true, fontSize: 13, tabSize: 2,
          minimap: { enabled: false }, scrollBeyondLastLine: false, padding: { top: 14, bottom: 14 },
          bracketPairColorization: { enabled: true }, ariaLabel: "分享的 JSON 编辑器"
        })
        fallback.hidden = true
        message("Vessel 局域网分享 · 只读快照 · 转换仅在当前页面生效")
      } catch (error) { message(`编辑器加载失败，已显示文本：${String(error)}`, true) }
    }, error => message(`编辑器加载失败，已显示文本：${String(error)}`, true))
  } catch (error) { message(String(error), true) }
}
void start()
