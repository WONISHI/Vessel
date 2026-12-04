import { gitAuthenticationEnvironment } from "./askpass"
import { spawn } from "node:child_process"

/**
 * 可中断 Git 及其传输/Hook 子进程；推送/拉取和 blame 共用此路径。
 * input 传入编辑器未保存缓冲区，供 blame --contents - 使用；未传时仍关闭 stdin，保留原远程操作行为。
 * 不能只取消 IPC Promise：AbortSignal 必须继续传到进程组终止逻辑，才能回收实际 Git 开销。
 */
export async function runCancellableGit(args: string[], cwd: string, signal: AbortSignal, cancelledMessage = "推送已取消", input?: string): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  signal.throwIfAborted()
  let binary = "git"
  const systemEnv: NodeJS.ProcessEnv = { ...process.env, ...gitAuthenticationEnvironment(), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" }
  let env = systemEnv
  try {
    const { setupEnvironment } = await import("dugite")
    const embedded = setupEnvironment({ ...systemEnv })
    binary = embedded.gitLocation
    env = embedded.env
  } catch { /* Fall back to system Git if the bundled environment is unavailable. */ }
  const run = (executable: string, environment: NodeJS.ProcessEnv) => new Promise<{ stdout: string; stderr: string; exitCode: number }>((resolve, reject) => {
    signal.throwIfAborted()
    const child = spawn(executable, args, { cwd, env: environment, detached: process.platform !== "win32", windowsHide: true, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] })
    child.stdin?.on("error", () => { /* Git may close stdin before consuming the buffer. */ })
    if (input !== undefined) child.stdin?.end(input)
    let stdout = "", stderr = ""
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      if (!child.pid) return
      if (process.platform === "win32") {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill())
      } else {
        const kill = (kind: NodeJS.Signals) => {
          try { process.kill(-child.pid!, kind) } catch { /* The group has already exited. */ }
        }
        kill("SIGTERM")
        timer = setTimeout(() => kill("SIGKILL"), 1000)
        timer.unref()
      }
    }
    signal.addEventListener("abort", stop, { once: true })
    if (signal.aborted) stop()
    const cleanup = () => {
      signal.removeEventListener("abort", stop)
      clearTimeout(timer)
    }
    child.stdout!.setEncoding("utf8").on("data", data => { stdout += data })
    child.stderr!.setEncoding("utf8").on("data", data => { stderr += data })
    child.on("error", error => { cleanup(); reject(error) })
    child.on("close", code => {
      cleanup()
      if (signal.aborted) reject(new Error(cancelledMessage))
      else resolve({ stdout, stderr, exitCode: code ?? 1 })
    })
  })
  try { return await run(binary, env) }
  catch (error) {
    if (!signal.aborted && binary !== "git" && (error as NodeJS.ErrnoException).code === "ENOENT") return run("git", systemEnv)
    throw error
  }
}
