import { useEffect, useLayoutEffect, useRef } from 'react'
import { registerGitFileOrder, type GitFileSection, type GitSelectionFocus } from '../file-selection-state'
import '../selection-focus.css'

/** Reveal the restored/current row once, without fighting manual scroll on background refreshes. */
export function useGitSelectionReveal(repo: string, path: string | undefined, active: boolean, ready: boolean, section: GitFileSection, focus?: GitSelectionFocus | null) {
 const root = useRef<HTMLDivElement>(null)
 useLayoutEffect(() => {
  if (!ready) return
  return registerGitFileOrder(repo, section, () => root.current ? [...root.current.querySelectorAll<HTMLElement>('[data-git-change-path]')].map(row => row.dataset.gitChangePath!) : undefined)
 }, [repo, section, ready])
 useEffect(() => {
  if (!active || !ready || !path) return
  const frame = requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-git-primary-file="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }))
  return () => cancelAnimationFrame(frame)
 }, [repo, path, active, ready])
 useEffect(() => {
  if (!active || !ready || !focus || focus.path !== path || focus.section !== section) return
  const remaining = focus.expiresAt - Date.now()
  if (remaining <= 0) return
  const row = [...root.current?.querySelectorAll<HTMLElement>('[data-git-change-path]') ?? []].find(row => row.dataset.gitChangePath === path)
  if (!row) return
  row.dataset.gitAutoFocus = ''
  row.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  row.focus({ preventScroll: true })
  const timer = setTimeout(() => { delete row.dataset.gitAutoFocus }, remaining)
  return () => { clearTimeout(timer); delete row.dataset.gitAutoFocus }
 }, [repo, path, active, ready, section, focus])
 return root
}
