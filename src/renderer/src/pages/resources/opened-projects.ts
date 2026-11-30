import { useEffect, useMemo, useSyncExternalStore } from "react"
import type { LibraryProject } from "./library-state"

// This window's open projects are separate from the persistent library and recents.
// They are also kept in the main process's local state file, so they survive a restart and do not depend on the
// (possibly remote) database or on the in-memory storage used in a remote data domain.
const key = "resource-open-projects"
const STATE_KEY = "resource-open-projects"
const event = "vessel:opened-resource-projects"
const snapshot = () => sessionStorage.getItem(key) || "[]"
const subscribe = (listener: () => void) => {
  window.addEventListener(event, listener)
  return () => window.removeEventListener(event, listener)
}
function parse(value: string): LibraryProject[] {
  try {
    const projects = JSON.parse(value)
    return Array.isArray(projects) ? projects.filter(item => typeof item?.name === "string" && typeof item?.path === "string" && item.path) : []
  } catch { return [] }
}
let hydrated: Promise<void> | undefined
/** Merges the saved list into this window once; saved projects come first, in their saved order. */
function hydrate(): Promise<void> {
  hydrated ??= Promise.resolve()
    .then(() => window.electronAPI?.localState?.get<unknown>(STATE_KEY))
    .then((saved) => {
      const restored = parse(JSON.stringify(saved ?? []))
      if (!restored.length) return
      const current = parse(snapshot())
      const merged = [...restored.filter((item) => !current.some((existing) => existing.path === item.path)), ...current]
      if (merged.length === current.length) return
      sessionStorage.setItem(key, JSON.stringify(merged))
      window.dispatchEvent(new Event(event))
    })
    .catch(() => {})
  return hydrated
}
/** Saved only after the stored list was read, so an early write can never replace it with a shorter one. */
const persist = () => { void hydrate().then(() => window.electronAPI?.localState?.set(STATE_KEY, parse(snapshot()))).catch(() => {}) }

export function rememberOpenedResourceProject(project: LibraryProject) {
  if (!project.path || !project.name) return
  const projects = parse(snapshot())
  const previous = projects.find(item => item.path === project.path)
  if (previous?.name === project.name) return
  const next = previous ? projects.map(item => item.path === project.path ? { name: project.name, path: project.path } : item) : [...projects, { name: project.name, path: project.path }]
  sessionStorage.setItem(key, JSON.stringify(next))
  window.dispatchEvent(new Event(event))
  persist()
}
export function isOpenedResourceProject(path: string) {
  return parse(snapshot()).some(project => project.path === path)
}
export function useOpenedResourceProjects() {
  useEffect(() => { void hydrate() }, [])
  const value = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => parse(value), [value])
}
