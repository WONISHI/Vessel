import { useEffect, useRef, useState, type ReactNode } from "react"
import { useFileChanges } from "@/components/workspace/hooks/file-changes"
import { ProjectDiagnosticsContext } from "./context"
import { isProjectSource, ProjectDiagnosticsStore } from "./store"

export function ProjectDiagnosticsProvider({ root, children }: { root: string; children: ReactNode }) {
  const [store] = useState(() => new ProjectDiagnosticsStore(root))
  const schedule = useRef(() => {})
  useEffect(() => {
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
      }, Math.max(1500, lastScan + 30000 - Date.now()))
    }
    schedule.current = () => { dirty = true; arm() }
    const off = store.subscribe(() => { if (dirty && !store.getSnapshot().scanning) arm() })
    arm()
    return () => { clearTimeout(timer); off(); schedule.current = () => {} }
  }, [store])
  useFileChanges(changes => {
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
