import { useFileChanges } from "@/components/workspace/hooks/file-changes"
import { createContext, useContext, useEffect, useRef, useState } from "react"

export type DayActivity = {
  date: string // "YYYY-MM-DD"
  create: number
  update: number
  delete: number
}

export type WorkspaceActivityStore = Record<string, DayActivity>

export type CalendarActivityItem = {
  date: string
  count: number
  level: number
}

export type MonthActivityItem = {
  date: string
  fullDate: string
  修改: number
  新建: number
  删除: number
  总计: number
}

/** Formats date. */
function formatDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/** Calculates level. */
function calculateLevel(count: number): number {
  if (count <= 0) return 0
  if (count <= 2) return 1
  if (count <= 5) return 2
  if (count <= 10) return 3
  return 4
}

/** Provides the workspace activity hook. */
export function useWorkspaceActivityTracker(workspacePath: string) {
  const [store, setStore] = useState<WorkspaceActivityStore>({})
  const [loading, setLoading] = useState(true)
  const sessionKeyRef = useRef("")
  const storeRef = useRef<WorkspaceActivityStore>({})
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const writes = useRef(Promise.resolve())
  const persist = (key: string, value: WorkspaceActivityStore) => {
    writes.current = writes.current.then(() => window.electronAPI.setAppState(key, value)).catch(console.error)
    return writes.current
  }
  const [todayDate, setTodayDate] = useState(() => formatDate(new Date()))
  useEffect(() => {
    const refreshDate = () => setTodayDate(formatDate(new Date()))
    const timer = window.setInterval(refreshDate, 60_000)
    window.addEventListener("focus", refreshDate)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refreshDate)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    let loaded = false
    sessionKeyRef.current = ""

    /** Loads load. */
    const load = async () => {
      if (!workspacePath) return
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(workspacePath))
      if (cancelled) return
      setLoading(true)
      const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("")
      const key = `workspace-activity:${hash}`
      sessionKeyRef.current = key

      const [saved, scanned] = await Promise.all([
        window.electronAPI.getAppState<WorkspaceActivityStore>(key),
        window.electronAPI.getAppState<{ at: number }>(`${key}:scan`)
      ])
      if (cancelled) return
      loaded = true
      storeRef.current = saved || {}
      setStore(storeRef.current)
      setLoading(false)
      // History is immediately usable. Reconcile timestamps at most once per day in the background.
      if (scanned?.at && Date.now() - scanned.at < 86400_000) return
      try {
        const initial = await window.electronAPI.scanWorkspaceActivity(workspacePath)
        if (cancelled) return
        for (const [date, record] of Object.entries(storeRef.current)) {
          const inferred = initial[date]
          initial[date] = { date, create: Math.max(record.create, inferred?.create || 0), update: Math.max(record.update, inferred?.update || 0), delete: record.delete }
        }
        storeRef.current = initial
        setStore(initial)
        await persist(key, initial)
        void window.electronAPI.setAppState(`${key}:scan`, { at: Date.now() }).catch(console.error)
      } catch (error) { if (!cancelled) console.error('后台更新工作区动态失败', error) }
    }

    void load().catch(error => { if (!cancelled) { console.error('读取工作区动态失败', error); setLoading(false) } })
    return () => {
      cancelled = true
      clearTimeout(saveTimer.current)
      if (loaded && sessionKeyRef.current) persist(sessionKeyRef.current, storeRef.current)
      sessionKeyRef.current = ''
    }
  }, [workspacePath, todayDate])

  // Listen to file changes in real time and persist to SQLite
  useFileChanges((changes) => {
    const root = workspacePath.replace(/[/\\]+$/, '') + '/'
    const ignored = new Set(['node_modules', 'dist', 'build', 'out', 'output', 'coverage', 'target', '.git', '.pnpm-store'])
    changes = changes.filter(change => change.path.startsWith(root) && !change.path.slice(root.length).split(/[/\\]/).some(segment => ignored.has(segment)))
    if (loading || !sessionKeyRef.current || !changes.length) return
    const today = formatDate(new Date())

    const prev = storeRef.current
    const currentToday = prev[today] || { date: today, create: 0, update: 0, delete: 0 }
    const record = { ...currentToday }
    for (const change of changes) {
      if (change.type === 'create') record.create++
      else if (change.type === 'update') record.update++
      else if (change.type === 'delete') record.delete++
    }
    const updated = { ...prev, [today]: record }
    storeRef.current = updated
    setStore(updated)
    clearTimeout(saveTimer.current)
    const key = sessionKeyRef.current
    saveTimer.current = setTimeout(() => persist(key, storeRef.current), 500)
  })

  // Prepare 365 days of Activity Calendar data
  const today = new Date()
  const calendarData: CalendarActivityItem[] = []
  const activityMap = new Map<string, DayActivity>()

  for (let i = 364; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
    const dateStr = formatDate(d)
    const record = store[dateStr] || { date: dateStr, create: 0, update: 0, delete: 0 }
    activityMap.set(dateStr, record)
    const count = record.create + record.update + record.delete
    calendarData.push({
      date: dateStr,
      count,
      level: calculateLevel(count)
    })
  }

  // Prepare 30 days of monthly Line Chart data
  const monthlyData: MonthActivityItem[] = []
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
    const dateStr = formatDate(d)
    const shortDate = `${d.getMonth() + 1}/${d.getDate()}`
    const record = store[dateStr] || { date: dateStr, create: 0, update: 0, delete: 0 }
    monthlyData.push({
      date: shortDate,
      fullDate: dateStr,
      修改: record.update,
      新建: record.create,
      删除: record.delete,
      总计: record.update + record.create + record.delete
    })
  }

  return {
    calendarData,
    activityMap,
    monthlyData,
    loading
  }
}

export const WorkspaceActivityContext = createContext<ReturnType<typeof useWorkspaceActivityTracker> | null>(null)

export function useWorkspaceActivity(_workspacePath: string) {
  const activity = useContext(WorkspaceActivityContext)
  if (!activity) throw new Error("Workspace activity requires its workspace provider")
  return activity
}
