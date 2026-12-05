import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from "react"
import { calendarDateKey } from "@vessel/utils"
import type { GitSearchOptions } from "@vessel/type/git"
import type { HistoryGraphStyle } from "./components/history-diagram-data"

interface GitViewState {
  activeTab: "status" | "history" | "search" | "stash" | "file-history"
  historyScope: "all" | "current"
  historyGraphStyle: HistoryGraphStyle
  selectedCommitIndex: number
  search: { query: string; field: GitSearchOptions["field"]; from: string; to: string; selected?: string; loaded: number }
  fileHistory: { path: string; expanded: string[]; selected?: string; loaded: number }
}

const snapshots = new Map<string, GitViewState>()
const listeners = new Map<string, Set<() => void>>()
export function updateGitViewState(repo: string, patch: Partial<GitViewState>) {
  snapshots.set(repo, { ...getGitViewState(repo), ...patch })
  listeners.get(repo)?.forEach(listener => listener())
}
export function getGitViewState(repo: string): GitViewState {
  let value = snapshots.get(repo)
  if (!value) {
    value = { activeTab: "status", historyScope: "all", historyGraphStyle: "default", selectedCommitIndex: 0, search: { query: "", field: "message", from: "1980-01-01", to: calendarDateKey(new Date()), loaded: 100 }, fileHistory: { path: "", expanded: [], loaded: 100 } }
    snapshots.set(repo, value)
  }
  return value
}

/** UI state belongs to the repository's session, including while its route is unmounted. */
export function useGitViewState<K extends keyof GitViewState>(repo: string, key: K): [GitViewState[K], Dispatch<SetStateAction<GitViewState[K]>>] {
  const subscribe = useCallback((listener: () => void) => {
    let entries = listeners.get(repo)
    if (!entries) listeners.set(repo, entries = new Set())
    entries.add(listener)
    return () => { entries.delete(listener); if (!entries.size) listeners.delete(repo) }
  }, [repo])
  const get = useCallback(() => getGitViewState(repo)[key], [repo, key])
  const value = useSyncExternalStore(subscribe, get, get)
  const set = useCallback<Dispatch<SetStateAction<GitViewState[K]>>>((update) => {
    const previous = getGitViewState(repo)
    const next = typeof update === "function" ? (update as (value: GitViewState[K]) => GitViewState[K])(previous[key]) : update
    if (Object.is(previous[key], next)) return
    snapshots.set(repo, { ...previous, [key]: next })
    listeners.get(repo)?.forEach(listener => listener())
  }, [repo, key])
  return [value, set]
}
