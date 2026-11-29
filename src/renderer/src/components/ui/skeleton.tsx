import { cn } from "@/lib/utils"

/** Renders the skeleton component. */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted dark:bg-white/[0.09]", className)}
      {...props}
    />
  )
}

export { Skeleton }
