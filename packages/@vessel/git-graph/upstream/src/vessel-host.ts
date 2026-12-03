import { AsyncLocalStorage } from "node:async_hooks"
import { spawn } from "node:child_process"
import { watch } from "node:fs"
import { gitAuthenticationEnvironment } from "../../../../../src/main/modules/git/askpass"

export interface HostAction { kind: string; [key: string]: unknown }
export const hostContext = new AsyncLocalStorage<{ settings: Record<string, unknown>; actions: HostAction[]; effects: Record<string, (...args: any[]) => any> }>()
export type AskpassEnvironment = Record<string, string>
export const ViewColumn = { Active: -1, Beside: -2, One: 1, Two: 2, Three: 3, Four: 4, Five: 5, Six: 6, Seven: 7, Eight: 8, Nine: 9 }
export const Uri = { file: (fsPath: string) => ({ fsPath }) }
export const workspace = {
  createFileSystemWatcher: (pattern: string) => {
    const root = pattern.replace(/\/\*\*$/, "")
    const listeners = new Set<(uri: { fsPath: string }) => void>()
    const change = (_event: string, file: string | Buffer | null) => { if (file) listeners.forEach(listener => listener({ fsPath: `${root}/${file.toString().replace(/\\/g, "/")}` })) }
    let watcher: ReturnType<typeof watch>
    try { watcher = watch(root, { recursive: true }, change) } catch { watcher = watch(root, change) }
    watcher.on("error", error => console.warn("[Git Graph] File watcher", error.message))
    const subscribe = (listener: (uri: { fsPath: string }) => void) => { listeners.add(listener); return { dispose: () => listeners.delete(listener) } }
    return { onDidCreate: subscribe, onDidChange: subscribe, onDidDelete: subscribe, dispose: () => { watcher.close(); listeners.clear() } }
  },
  getConfiguration: () => ({
    get: <T>(key: string, fallback?: T): T => (hostContext.getStore()?.settings[key] ?? fallback) as T,
    inspect: (key: string) => ({ globalValue: hostContext.getStore()?.settings[key] })
  })
}

/** Buffer-preserving Git execution with Vessel's bundled executable and authentication. */
export async function spawnGitProcess(args: string[], cwd: string): Promise<[{ code: number; error: Error | null }, Buffer, string]> {
  const base = { ...process.env, ...gitAuthenticationEnvironment(), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" }
  let executable = "git", env = base
  try { const { setupEnvironment } = await import("dugite"); const setup = setupEnvironment(base); executable = setup.gitLocation; env = setup.env as typeof base } catch { /* System Git fallback. */ }
  const run = (binary: string, environment: NodeJS.ProcessEnv) => new Promise<[{ code: number; error: Error | null }, Buffer, string]>((resolve, reject) => {
    const child = spawn(binary, args, { cwd, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    const stdout: Buffer[] = [], stderr: Buffer[] = []
    child.stdout.on("data", data => stdout.push(data))
    child.stderr.on("data", data => stderr.push(data))
    child.once("error", reject)
    child.once("close", code => resolve([{ code: code ?? -1, error: null }, Buffer.concat(stdout), Buffer.concat(stderr).toString()]))
  })
  try { return await run(executable, env) }
  catch (error) { if (executable !== "git" && (error as NodeJS.ErrnoException).code === "ENOENT") return run("git", base); throw error }
}
