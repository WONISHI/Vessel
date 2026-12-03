import { useEffect, useRef, useState } from "react"
import type { BackupStatus } from "@vessel/type"
import { toast } from "@/components/ui/sonner"

export function useWorkspaceSync(active: boolean) {
  const [state, setState] = useState({ enabled: false, running: false, workspace: "", error: "" })
  const pending = useRef(false)
  const failure = useRef("")
  const lastSyncTime = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!active) return
    let alive = true, revision = 0
    const errorFor = (status: BackupStatus) => {
      if (status.running || (status.time && status.time !== lastSyncTime.current)) failure.current = ""
      if (status.time) lastSyncTime.current = status.time
      return status.error || failure.current
    }
    const refresh = () => {
      if (!window.electronAPI?.getSettings || !window.electronAPI?.getBackupStatus) return
      const request = ++revision
      void Promise.all([window.electronAPI.getSettings(), window.electronAPI.getBackupStatus()]).then(([settings, status]) => {
        if (alive && request === revision) setState({ enabled: Boolean(settings.backup?.enabled && settings.backup.workspacePath), running: pending.current || status.running, workspace: settings.backup?.workspacePath || "", error: errorFor(status) })
      }).catch(() => {})
    }
    const statusChanged = (event: Event) => {
      const status = (event as CustomEvent<BackupStatus>).detail
      if (status) {
        revision++
        const error = errorFor(status)
        setState(value => ({ ...value, running: pending.current || status.running, error }))
      } else refresh()
    }
    refresh()
    const timer = setInterval(refresh, 10000)
    window.addEventListener("vessel:sync-status", statusChanged)
    window.addEventListener("vessel:sync-context", refresh)
    window.addEventListener("vessel:settings-saved", refresh)
    window.addEventListener("vessel:request-page-sync-state", refresh)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener("vessel:sync-status", statusChanged)
      window.removeEventListener("vessel:sync-context", refresh)
      window.removeEventListener("vessel:settings-saved", refresh)
      window.removeEventListener("vessel:request-page-sync-state", refresh)
    }
  }, [active])
  const sync = async () => {
    if (!active || !state.enabled || state.running || pending.current) return
    pending.current = true
    failure.current = ""
    setState(value => ({ ...value, running: true, error: "" }))
    window.dispatchEvent(new CustomEvent("vessel:sync-status", { detail: { running: true } }))
    let result: BackupStatus = { running: false }
    try {
      result = await window.electronAPI.runBackup(undefined, state.workspace)
      failure.current = result.error || ""
      if (result.error) toast.error(result.error)
      else toast.success("工作区同步完成")
    } catch (error) {
      failure.current = String(error)
      result = { running: false, error: failure.current }
      toast.error(failure.current)
    }
    finally {
      pending.current = false
      setState(value => ({ ...value, running: false, error: failure.current }))
      window.dispatchEvent(new CustomEvent("vessel:sync-status", { detail: result }))
    }
  }
  return { ...state, sync }
}
