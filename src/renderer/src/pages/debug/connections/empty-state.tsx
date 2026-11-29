import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

/** Centered icon + copy + optional action, shared by the connection tools. */
export function EmptyState({ icon: Icon, title, description, action, compact = false }: { icon: LucideIcon; title: string; description: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center text-center ${compact ? "px-4 py-8" : "px-6 py-12"}`}>
      <span className={`mb-4 grid place-items-center rounded-2xl bg-gradient-to-br from-green-50 to-emerald-100 text-green-600 shadow-sm ring-1 ring-green-100 dark:from-green-500/15 dark:to-emerald-500/10 dark:ring-green-500/20 ${compact ? "size-12" : "size-16"}`}><Icon className={compact ? "size-5" : "size-7"} /></span>
      <p className={`font-semibold ${compact ? "text-xs" : "text-sm"}`}>{title}</p>
      <p className={`mt-1.5 max-w-xs leading-relaxed text-muted-foreground ${compact ? "text-[11px]" : "text-xs"}`}>{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
