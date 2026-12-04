import { DateCalendar } from "@/components/read-only-date-popover/components/date-calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useEffect, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"

/** Shares the same read-only calendar popup between property dates and the status clock. */
export function ReadOnlyDatePopover({ date, children, label, className }: { date: Date; children: ReactNode; label: string; className?: string }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    // Native guest surfaces can otherwise consume input despite the DOM cover.
    const style = document.createElement("style")
    style.dataset.calendarGuestGuard = ""
    style.textContent = "iframe, webview { pointer-events: none !important; }"
    document.head.append(style)
    return () => style.remove()
  }, [open])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={className}
        >
          {children}
        </button>
      </PopoverTrigger>
      {/* Embedded documents do not bubble pointer events into Radix's outside listener. */}
      {open && createPortal(<div
        data-calendar-dismiss-layer=""
        aria-hidden="true"
        style={{ position: "fixed", inset: 0, zIndex: 299, pointerEvents: "auto", WebkitAppRegion: "no-drag" } as CSSProperties}
        onPointerDown={event => { event.preventDefault(); setOpen(false) }}
        onClick={event => { event.preventDefault(); setOpen(false) }}
      />, document.body)}
      <PopoverContent
        align="end"
        className="vessel-date-popover z-[300] w-[320px] max-w-[calc(100vw-16px)] overflow-hidden rounded-xl border-0 bg-white p-0 pb-3 shadow-2xl"
      >
        <DateCalendar date={date} />
      </PopoverContent>
    </Popover>
  )
}
