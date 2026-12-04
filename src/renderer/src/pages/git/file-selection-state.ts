import type { GitFileStatus, GitStatusResult } from '@vessel/type'
export type GitFileSection = 'staged' | 'unstaged' | 'conflicts'
export type GitSelectionFocus = { path: string; section: GitFileSection; expiresAt: number }
export interface GitFileSelectionState {
 selectedFile: GitFileStatus | null
 selectedStagedPaths: string[]; selectedUnstagedPaths: string[]; selectedConflictPaths: string[]
 activeFileSection: GitFileSection
 lastStagedClickedIndex: number; lastUnstagedClickedIndex: number; lastConflictClickedIndex: number
 selectionFocus: GitSelectionFocus | null
}
const snapshots = new Map<string, GitFileSelectionState>()
const listeners = new Map<string, Set<() => void>>()
const lastFiles = new Map<string, Record<GitFileSection, GitFileStatus[]>>()
const visibleOrders = new Map<string, Map<GitFileSection, () => string[] | undefined>>()

/** Read the outgoing DOM order before a refreshed status replaces its rows. */
export function registerGitFileOrder(repo: string, section: GitFileSection, read: () => string[] | undefined) {
 const views = visibleOrders.get(repo) ?? new Map()
 views.set(section, read); visibleOrders.set(repo, views)
 return () => { if (views.get(section) === read) views.delete(section); if (!views.size && visibleOrders.get(repo) === views) visibleOrders.delete(repo) }
}

export function captureGitFileOrder(repo: string) {
 const displayed = new Map<GitFileSection, string[]>()
 visibleOrders.get(repo)?.forEach((read, section) => { const paths = read(); if (paths) displayed.set(section, paths) })
 return displayed
}
export function getGitFileSelection(repo: string): GitFileSelectionState {
 let value = snapshots.get(repo)
 if (!value) {
  value = { selectedFile: null, selectedStagedPaths: [], selectedUnstagedPaths: [], selectedConflictPaths: [], activeFileSection: 'unstaged', lastStagedClickedIndex: -1, lastUnstagedClickedIndex: -1, lastConflictClickedIndex: -1, selectionFocus: null }
  snapshots.set(repo, value)
 }
 return value
}
export function subscribeGitFileSelection(repo: string, listener: () => void) {
 const list = listeners.get(repo) || new Set<() => void>()
 list.add(listener); listeners.set(repo, list)
 return () => { list.delete(listener); if (!list.size) listeners.delete(repo) }
}
export function updateGitFileSelection(repo: string, update: (previous: GitFileSelectionState) => GitFileSelectionState) {
 const previous = getGitFileSelection(repo), next = update(previous)
 if (next === previous) return
 snapshots.set(repo, next)
 listeners.get(repo)?.forEach((listener) => listener())
}

/** Reconcile cached selection against fresh Git status, preserving its staged/working-tree context. */
export function reconcileGitFileSelection(repo: string, status: GitStatusResult, displayed = captureGitFileOrder(repo)) {
 const files = { staged: status.staged, unstaged: [...status.unstaged, ...status.untracked], conflicts: status.conflicts }
 const previousFiles = lastFiles.get(repo)
 lastFiles.set(repo, files)
 updateGitFileSelection(repo, (previous) => {
  const byPath = { staged: new Map(files.staged.map((file) => [file.path, file])), unstaged: new Map(files.unstaged.map((file) => [file.path, file])), conflicts: new Map(files.conflicts.map((file) => [file.path, file])) }
  const selected = {
   staged: previous.selectedStagedPaths.filter((path) => byPath.staged.has(path)),
   unstaged: previous.selectedUnstagedPaths.filter((path) => byPath.unstaged.has(path)),
   conflicts: previous.selectedConflictPaths.filter((path) => byPath.conflicts.has(path))
  }
  const order: GitFileSection[] = [previous.activeFileSection, ...(['conflicts', 'unstaged', 'staged'] as const).filter((section) => section !== previous.activeFileSection)]
  const removed = !!previous.selectedFile && !byPath[previous.activeFileSection].has(previous.selectedFile.path)
  let section: GitFileSection | undefined = byPath[previous.activeFileSection].has(previous.selectedFile?.path || '') ? previous.activeFileSection : undefined
  let file = section ? byPath[section].get(previous.selectedFile!.path)! : null
  if (!file && removed) {
   const source = previous.activeFileSection
   const paths = displayed.get(source) ?? previousFiles?.[source].map(file => file.path) ?? []
   const index = paths.indexOf(previous.selectedFile!.path)
   const adjacent = index >= 0 ? [...paths.slice(index + 1), ...paths.slice(0, index).reverse()].find(path => byPath[source].has(path)) : undefined
   if (adjacent) { section = source; file = byPath[source].get(adjacent)! }
  }
  // Follow a moved file only after the source list has no surviving neighbour.
  if (!file) {
   section = order.find(section => byPath[section].has(previous.selectedFile?.path || ''))
   if (section) file = byPath[section].get(previous.selectedFile!.path)!
  }
  if (!file) {
   section = order.find((section) => selected[section].length > 0)
   if (section) file = byPath[section].get(selected[section][0])!
  }
  if (!file) {
   section = (['conflicts', 'unstaged', 'staged'] as const).find(section => displayed.has(section) ? displayed.get(section)!.some(path => byPath[section].has(path)) : files[section].length > 0)
   file = section ? (displayed.has(section) ? displayed.get(section)!.map(path => byPath[section!].get(path)).find(Boolean) : files[section][0]) ?? null : null
  }
  section ||= previous.activeFileSection
  const moved = file?.path !== previous.selectedFile?.path || section !== previous.activeFileSection
  if (file && (!previous.selectedFile || moved) && !selected[section].includes(file.path)) selected[section] = [...selected[section], file.path]
  const next: GitFileSelectionState = {
   selectedFile: file, selectedStagedPaths: selected.staged, selectedUnstagedPaths: selected.unstaged, selectedConflictPaths: selected.conflicts,
   activeFileSection: section,
   lastStagedClickedIndex: section === 'staged' && file ? files.staged.findIndex((entry) => entry.path === file.path) : -1,
   lastUnstagedClickedIndex: section === 'unstaged' && file ? files.unstaged.findIndex((entry) => entry.path === file.path) : -1,
   lastConflictClickedIndex: section === 'conflicts' && file ? files.conflicts.findIndex((entry) => entry.path === file.path) : -1,
   selectionFocus: removed && moved && file ? { path: file.path, section, expiresAt: Date.now() + 2000 } : moved ? null : previous.selectionFocus
  }
  // Keep snapshots stable when background refreshes report the same selection.
  return JSON.stringify(previous) === JSON.stringify(next) ? previous : next
 })
}
