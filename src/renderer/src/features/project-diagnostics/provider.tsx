import { useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { WorkspaceVisible } from "@/components/workspace/components/layout-main/document-cache"
import { useFileChanges } from "@/components/workspace/hooks/file-changes"
import { ProjectDiagnosticsContext } from "./context"
import { isProjectSource, ProjectDiagnosticsStore } from "./store"

export function ProjectDiagnosticsProvider({ root, children }: { root: string; children: ReactNode }) {
  const [store] = useState(() => new ProjectDiagnosticsStore(root))
  const schedule = useRef(() => {})
  const visible = useContext(WorkspaceVisible)
  useEffect(() => {
    // 隐藏时撤销后续自动扫描；已提交到主进程的扫描不会在此中断。
    // 重新显示时从 dirty=true 开始检查，补偿监听暂停期间遗漏的改动，不能只复用旧的 scanned 状态。
    if (!visible) return
    let dirty = true
    let lastScan = -Infinity
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (store.getSnapshot().scanning) return // Retry after the ongoing scan publishes its result.
        dirty = false
        lastScan = Date.now()
        void store.scan()
      // 1.5 秒合并短时变更，连续改动时两次扫描至少间隔 30 秒；这不是固定周期轮询。
      }, Math.max(1500, lastScan + 30000 - Date.now()))
    }
    schedule.current = () => { dirty = true; arm() }
    const off = store.subscribe(() => { if (dirty && !store.getSnapshot().scanning) arm() })
    arm()
    return () => { clearTimeout(timer); off(); schedule.current = () => {} }
  }, [store, visible])
  useFileChanges(changes => {
    if (!visible) return
    store.removePaths(changes.filter(change => change.type === "delete").map(change => change.path))
    const prefix = `${root.replace(/\\/g, "/").replace(/\/$/, "")}/`
    if (changes.some(change => {
      const path = change.path.replace(/\\/g, "/")
      return path.startsWith(prefix) && !/(?:^|\/)(?:node_modules|\.git|dist|build|out|coverage|\.next|\.nuxt|\.output)(?:\/|$)/.test(path.slice(prefix.length))
        && (change.type === "delete" || isProjectSource(path) || /(?:^|\/)(?:tsconfig(?:\.[^/]+)?|jsconfig|package)\.json$/.test(path))
    })) schedule.current()
  })
  return <ProjectDiagnosticsContext.Provider value={store}>{children}</ProjectDiagnosticsContext.Provider>
}
