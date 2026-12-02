import type { WorkspaceData } from "@vessel/type"
import type { LibraryProject } from "./library-state"

type SelectedProject = WorkspaceData & { initialFile?: string }
const storageKey = "resource_current_project"
const deviceKey = "resource-current-project"

function isProject(value: unknown): value is LibraryProject {
  if (!value || typeof value !== "object") return false
  const { name, path } = value as Partial<LibraryProject>
  return typeof name === "string" && !!name && typeof path === "string" && !!path
}

export function readSelectedResourceProject(): SelectedProject | null {
  try {
    const project = JSON.parse(localStorage.getItem(storageKey) || "null") as SelectedProject | null
    return isProject(project) ? { ...project, files: Array.isArray(project.files) ? project.files : [] } : null
  } catch { return null }
}

function persistProject(project: LibraryProject | null) {
  void window.electronAPI?.localState?.set(deviceKey, project).catch(error => console.error("保存当前项目失败", error))
}

export function selectResourceProject({ name, path }: LibraryProject, initialFile?: string) {
  const selected = { name, path, files: [], initialFile }
  localStorage.setItem(storageKey, JSON.stringify(selected))
  persistProject({ name, path })
  return selected
}

/** Warm the renderer selection before navigation can fall back to a pinned project. */
export async function restoreSelectedResourceProject(): Promise<SelectedProject | null> {
  const initial = localStorage.getItem(storageKey)
  const current = readSelectedResourceProject()
  if (current?.initialFile) return current
  try {
    const saved = await window.electronAPI?.localState?.get<unknown>(deviceKey)
    if (localStorage.getItem(storageKey) !== initial) return readSelectedResourceProject()
    if (!isProject(saved)) {
      if (current) persistProject({ name: current.name, path: current.path })
      return current
    }
    if (saved.path !== current?.path && window.electronAPI.getExternalPathInfo) {
      const entry = await window.electronAPI.getExternalPathInfo(saved.path)
      if (entry.kind !== "directory") return readSelectedResourceProject()
    }
    if (localStorage.getItem(storageKey) !== initial) return readSelectedResourceProject()
    const restored = { name: saved.name, path: saved.path, files: [] }
    localStorage.setItem(storageKey, JSON.stringify(restored))
    return restored
  } catch { return readSelectedResourceProject() }
}

export function clearSelectedResourceProject(path: string) {
  if (readSelectedResourceProject()?.path !== path) return
  localStorage.removeItem(storageKey)
  persistProject(null)
  window.dispatchEvent(new Event("vessel:resource-changed"))
}
