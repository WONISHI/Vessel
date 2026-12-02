import { createContext, useContext, useSyncExternalStore } from "react"
import { emptyDiagnostics, type ProjectDiagnosticsStore } from "./store"

export const ProjectDiagnosticsContext = createContext<ProjectDiagnosticsStore | null>(null)
const unsubscribe = () => {}
const noSubscription = () => unsubscribe

export function useProjectDiagnostics() { return useContext(ProjectDiagnosticsContext) }

export function useProjectDiagnosticCount() {
  const store = useProjectDiagnostics()
  return useSyncExternalStore(store?.subscribe ?? noSubscription, () => store?.getSnapshot().errors ?? 0)
}

export function useProjectDiagnosticDecoration(path: string) {
  const store = useProjectDiagnostics()
  return useSyncExternalStore(store?.subscribe ?? noSubscription, () => store?.getDecoration(path))
}

export function useProjectDiagnosticFile(path: string) {
  const store = useProjectDiagnostics()
  return useSyncExternalStore(store?.subscribe ?? noSubscription, () => store?.getFile(path))
}

export function useProjectDiagnosticSnapshot() {
  const store = useProjectDiagnostics()
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getSnapshot ?? (() => emptyDiagnostics))
}
