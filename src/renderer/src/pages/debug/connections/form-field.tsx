import type { ReactNode } from "react"

/** Label + control row used by the connection forms. */
export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`flex min-w-0 flex-col gap-1.5 text-xs font-medium text-stone-500 ${className}`}>{label}{children}</label>
}
