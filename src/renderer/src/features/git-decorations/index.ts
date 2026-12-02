import { useCallback, useSyncExternalStore } from "react"

export type GitDecorationCode = "M" | "A" | "U" | "D" | "C" | "R"
type Store = { files: Map<string, GitDecorationCode>; folders: Map<string, GitDecorationCode> }
const stores = new Map<string, Store>()
const pending = new Map<string, Promise<void>>()
const listeners = new Map<string, Map<string, { path: string; folder: boolean; notify: Set<() => void> }>>()
const statusAt = (store: Store | undefined, path: string, folder: boolean) => (folder ? store?.folders.get(path) : undefined) ?? store?.files.get(path)
const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/$/, "")

/** Reads `git status` once for a workspace; callers refresh only when Git history or the index may have changed. */
export function refreshGitDecorations(root: string) {
  const key = norm(root)
  const running = pending.get(key)
  if (running) return running
  const task = window.electronAPI.getGitDecorations(root).then((result) => {
    const files = new Map<string, GitDecorationCode>(), folders = new Map<string, GitDecorationCode>()
    // Git statuses have equal weight in VS Code. The first descendant in path order supplies the color.
    const ignoreCase = /Mac|Win/i.test(navigator.platform)
    const entries = (result?.entries ?? []).map(entry => {
      const path = norm(entry.path)
      const order = (ignoreCase ? path.toLowerCase() : path).replaceAll("/", "\0")
      return { path, code: entry.code, order }
    })
    entries.sort((a, b) => a.order < b.order ? -1 : Number(a.order > b.order))
    for (const { path, code } of entries) {
      files.set(path, code)
      // Like VS Code, deleted files are not propagated to parent folders.
      if (code === "D") continue
      for (let parent = path.slice(0, path.lastIndexOf("/")); parent.length >= key.length; parent = parent.slice(0, parent.lastIndexOf("/"))) {
        if (!folders.has(parent)) folders.set(parent, code)
        if (parent.length === key.length) break
      }
    }
    const previous = stores.get(key)
    const same = previous && previous.files.size === files.size && [...files].every(([path, code]) => previous.files.get(path) === code)
    if (!same) {
      stores.set(key, { files, folders })
      for (const entry of listeners.get(key)?.values() ?? []) {
        if (statusAt(previous, entry.path, entry.folder) !== statusAt({ files, folders }, entry.path, entry.folder)) entry.notify.forEach(listener => listener())
      }
    }
  }).catch(() => {}).finally(() => { pending.delete(key) })
  pending.set(key, task)
  return task
}

/** Route notifications to subscribed resource paths, including propagated folder status. */
export function useGitDecoration(root: string | undefined, path: string, folder: boolean): GitDecorationCode | undefined {
  const rootKey = root && norm(root), key = norm(path)
  const subscribe = useCallback((listener: () => void) => {
    if (!rootKey) return () => {}
    let resources = listeners.get(rootKey)
    if (!resources) listeners.set(rootKey, resources = new Map())
    const id = `${folder ? "d" : "f"}:${key}`
    let entry = resources.get(id)
    if (!entry) resources.set(id, entry = { path: key, folder, notify: new Set() })
    entry.notify.add(listener)
    return () => {
      entry.notify.delete(listener)
      if (!entry.notify.size) resources.delete(id)
      if (!resources.size) listeners.delete(rootKey)
    }
  }, [rootKey, key, folder])
  const snapshot = () => rootKey ? statusAt(stores.get(rootKey), key, folder) : undefined
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

export const gitDecorationStyle: Record<GitDecorationCode, { label: string; title: string; text: string }> = {
  M: { label: "M", title: "已修改", text: "text-[#895503] dark:text-[#e2c08d]" },
  A: { label: "A", title: "已暂存的新文件", text: "text-[#587c0c] dark:text-[#81b88b]" },
  U: { label: "U", title: "未跟踪", text: "text-[#007100] dark:text-[#73c991]" },
  R: { label: "R", title: "已重命名", text: "text-[#007100] dark:text-[#73c991]" },
  D: { label: "D", title: "已删除", text: "text-[#ad0707] dark:text-[#c74e39]" },
  C: { label: "C", title: "存在冲突", text: "text-[#ad0707] dark:text-[#e4676b]" }
}
