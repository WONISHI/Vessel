import { createRequire } from "node:module"

type MacPasteNative = { activate: (pid: number) => void; frontmostPid: () => number; paste: (pid: number) => void }
const load = createRequire(__filename)
let native: MacPasteNative | undefined
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** Wait without blocking Electron's main event loop, then recheck focus before sending keys. */
export async function performMacPaste(pid: number, api: MacPasteNative) {
  api.activate(pid)
  let focused = false
  for (let attempt = 0; attempt < 40; attempt++) {
    await delay(25)
    if (api.frontmostPid() === pid) { focused = true; break }
  }
  if (!focused) throw new Error("无法恢复原来的输入应用；内容已复制，可手动粘贴。")
  await delay(80)
  if (api.frontmostPid() !== pid) throw new Error("输入焦点已改变，已取消自动粘贴；内容已复制，可手动粘贴。")
  api.paste(pid)
}

export async function pasteToMacApplication(pid: number, path: string) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 2147483647) throw new Error("粘贴目标无效")
  try { native ??= load(path) as MacPasteNative }
  catch { throw new Error("原生粘贴组件未安装或版本不匹配，请更新并重新启动 Vessel；内容已复制，可手动粘贴。") }
  await performMacPaste(pid, native)
}
