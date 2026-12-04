import type { FileChange } from "@vessel/type"
import { useEffect, useLayoutEffect, useRef } from "react"
import { documentSession } from "@/components/core/canvas/session/document-session"
const eventName = "vessel:files-changed"
const resumedEvent = "vessel:workspace-watch-resumed"
const watches = new Map<string, { users: number; close: () => void }>()

/** 按 root 共享原生监听；enabled=false 释放当前使用方，最后一个使用方离开时才真正停止。 */
export function useDirectoryWatch(root: string, enabled = true) {
  useEffect(() => {
    if (!enabled || !window.electronAPI.watchStart) return
    let entry = watches.get(root)
    if (!entry) {
      let disposed = false
      let id: string | undefined
      const off = window.electronAPI.onFilesChanged((directory, changes, error) => {
        if (directory !== root) return
        if (error) console.error("文件监听失败", error)
        window.dispatchEvent(new CustomEvent(eventName, { detail: changes }))
      })
      entry = {
        users: 0,

        /** Closes close. */
        close: () => {
          disposed = true
          off()
          if (id) void window.electronAPI.watchStop(id).catch(() => {})
        }
      }
      watches.set(root, entry)
      void window.electronAPI
        .watchStart(root)
        .then((value) => {
          if (disposed) void window.electronAPI.watchStop(value).catch(() => {})
          else {
            id = value
            // 原生监听不回放停止期间的事件；订阅成功后通知目录树和文本视图重新校验磁盘。
            // 这是恢复通知，不是文件创建事件，不能伪造 create/delete 影响标签或 Git 状态。
            window.dispatchEvent(new CustomEvent(resumedEvent, { detail: root }))
          }
        })
        .catch((error) => console.error("无法监听目录", error))
    }
    entry.users++
    return () => {
      if (--entry.users === 0) {
        entry.close()
        watches.delete(root)
      }
    }
  }, [root, enabled])
}

/** Provides the file changes hook. */
export function useFileChanges(callback: (changes: FileChange[]) => void) {
  const latest = useRef(callback)
  useLayoutEffect(() => {
    latest.current = callback
  }, [callback])
  useEffect(() => {
    /** Performs the listener operation. */
    const listener = (event: Event) => latest.current((event as CustomEvent<FileChange[]>).detail)
    window.addEventListener(eventName, listener)
    return () => window.removeEventListener(eventName, listener)
  }, [])
}
/** Keep programmatic reloads distinct from edits; reject reads superseded by local input. */
export function useExternalContent(path: string, content: string | undefined, apply: (content: string) => void, waitForWrites?: (path: string) => Promise<void>) {
  const latest = useRef({ path, content, apply, waitForWrites })
  useLayoutEffect(() => {
    latest.current = { path, content, apply, waitForWrites }
  }, [path, content, apply, waitForWrites])
  const request = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const refresh = () => {
    const snapshot = latest.current
    const revision = ++request.current
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      void Promise.resolve(snapshot.waitForWrites?.(path))
        .then(() => {
          if (request.current !== revision || latest.current.path !== path || latest.current.content !== snapshot.content) return undefined
          return window.electronAPI.readContent(path)
        })
        .then((value) => {
          if (value !== undefined && request.current === revision && latest.current.path === path && latest.current.content === snapshot.content && value !== latest.current.content) latest.current.apply(value)
        })
        .catch(() => {})
    }, 100)
  }
  useFileChanges((changes) => {
    if (changes.some((change) => change.path === path && change.type !== "delete")) refresh()
  })
  useEffect(() => {
    const resumed = (event: Event) => {
      const root = (event as CustomEvent<string>).detail
      if (typeof root !== "string" || (!path.startsWith(`${root}/`) && !path.startsWith(`${root}\\`)) || latest.current.content === undefined) return
      const session = documentSession(path)
      // 恢复监听只刷新干净内容；失败保存的草稿、进行中的写入优先，不能被旧磁盘内容覆盖。
      // refresh 内还会比较请求版本与本地内容，防止读取期间的新输入被覆盖。
      if (session.draft !== undefined || session.pending) return
      refresh()
    }
    window.addEventListener(resumedEvent, resumed)
    return () => window.removeEventListener(resumedEvent, resumed)
  }, [path])
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      request.current++
    },
    [path]
  )
}
