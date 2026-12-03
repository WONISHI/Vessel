import { Button } from "@/components/ui/button"
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "@/components/ui/carousel"
import { cn } from "@/lib/utils"
import { dateKey, festivalLabel, fromKey, lunarLabel, monthDays } from "@/pages/todos/calendar"
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import "@/pages/todos/todo-calendar.css"

/** Keeps only the outgoing and incoming months, including direct year jumps. */
function MonthCarousel({ from, to, children, onMonth }: { from: number; to: number; children: (month: Date, active: boolean) => ReactNode; onMonth: (month: Date) => void }) {
  const [api, setApi] = useState<CarouselApi>()
  const months = from === to ? [to] : [Math.min(from, to), Math.max(from, to)]
  const startIndex = months.indexOf(from), targetIndex = months.indexOf(to)
  useEffect(() => {
    if (!api || from === to) return
    const frame = requestAnimationFrame(() => api.scrollTo(targetIndex, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false))
    return () => cancelAnimationFrame(frame)
  }, [api, from, to, targetIndex])
  return <Carousel
    aria-label="切换日历月份"
    opts={{ startIndex, containScroll: false, watchDrag: false, watchFocus: false, duration: 22 }}
    setApi={setApi}
    onKeyDownCapture={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      onMonth(new Date(Math.floor(to / 12), to % 12 + (event.key === 'ArrowLeft' ? -1 : 1), 1, 12))
    }}
  >
    <CarouselContent className="ml-0 items-start">
      {months.map(value => <CarouselItem key={value} className="pl-0" aria-label={`${Math.floor(value / 12)}年${value % 12 + 1}月`} aria-hidden={value !== to} inert={value !== to}>
        {children(new Date(Math.floor(value / 12), value % 12, 1, 12), value === to)}
      </CarouselItem>)}
    </CarouselContent>
  </Carousel>
}

/** Shared month view for the todo page and read-only date popovers. */
export function LunarMonthCalendar({ selected, month, onSelect, onMonth, getCount, compact = false }: { selected: string; month: Date; onSelect: (date: string) => void; onMonth: (month: Date) => void; getCount?: (date: string) => number; compact?: boolean }) {
  const monthIndex = month.getFullYear() * 12 + month.getMonth()
  const [transition, setTransition] = useState({ from: monthIndex, to: monthIndex })
  if (transition.to !== monthIndex) setTransition({ from: transition.to, to: monthIndex })
  const day = fromKey(selected),
    today = dateKey(new Date()),
    days = monthDays(month)
  const move = (delta: number) => onMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1, 12))
  const goToday = () => { const date = new Date(); onMonth(new Date(date.getFullYear(), date.getMonth(), 1, 12)); onSelect(dateKey(date)) }
  return (
    <section
      aria-label="月份日历"
      className={cn("overflow-hidden bg-white", !compact && "rounded-2xl border border-stone-200")}
    >
      <header className={cn("flex flex-wrap items-center justify-between gap-2 px-3", compact ? "py-2" : "border-b border-stone-100 py-3")}>
        <div>
          <h2 aria-live="polite" className={cn("font-bold", compact ? "text-sm" : "text-base")}>
            <button type="button" aria-label="回到今天" data-title="回到今天" onClick={goToday} className="rounded text-left hover:text-green-700 focus-visible:outline-2 focus-visible:outline-green-600">
            {month.getFullYear()}年{month.getMonth() + 1}月{Math.min(day.getDate(), new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate())}日
            </button>
          </h2>
        </div>
        <div className="flex gap-1">
          {[
            { label: "上一年", delta: -12, Icon: ChevronsLeft },
            { label: "上个月", delta: -1, Icon: ChevronLeft },
            { label: "今天", delta: 0, Icon: null },
            { label: "下个月", delta: 1, Icon: ChevronRight },
            { label: "下一年", delta: 12, Icon: ChevronsRight }
          ].map(({ label, delta, Icon }) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              className={cn("todo-calendar-nav text-xs hover:bg-green-700 active:bg-green-800 hover:!text-white active:!text-white", compact ? "h-6 px-1" : "h-7 px-1.5", !Icon && "bg-green-700 !text-white hover:bg-green-800 hover:!text-white")}
              data-today={!Icon ? "true" : undefined}
              aria-label={label}
              data-title={label}
              onClick={() => (delta ? move(delta) : goToday())}
            >
              {Icon ? <Icon className="size-3.5" /> : label}
            </Button>
          ))}
        </div>
      </header>
      <div className="p-2">
        <div className="grid grid-cols-7 gap-1">
          {"一二三四五六日".split("").map((label, i) => (
            <div
              key={label}
              className={cn("py-1.5 text-center text-[11px]", i < 5 ? "font-bold text-black dark:text-stone-100" : "font-normal text-stone-500")}
            >
              {label}
            </div>
          ))}
        </div>
        <div className="todo-calendar-month-viewport" style={{ height: `calc(${days.length / 7} * ${compact ? '2.75rem' : '3.25rem'} - .25rem)` }}>
        <MonthCarousel key={`${transition.from}:${transition.to}`} from={transition.from} to={transition.to} onMonth={onMonth}>
          {(displayMonth, active) => <div className="grid grid-cols-7 gap-1">
          {monthDays(displayMonth).map((date) => {
            const key = dateKey(date),
              count = getCount?.(key) ?? 0
            return (
              <button
                key={key}
                type="button"
                aria-label={`${key} ${lunarLabel(date, true)}`}
                aria-pressed={active && key === selected}
                onClick={() => onSelect(key)}
                className={cn(
                  "todo-calendar-day relative flex min-w-0 w-full flex-col items-center justify-center overflow-hidden rounded-md border border-transparent bg-white p-0.5 text-center hover:bg-emerald-50",
                  compact ? "h-10" : "h-12",
                  date.getMonth() !== displayMonth.getMonth() && "opacity-40",
                  active && key === selected && "border-green-600 bg-emerald-50"
                )}
              >
                <span className={cn("relative inline-flex h-4 items-center justify-center text-xs font-normal text-stone-500", date.getMonth() === displayMonth.getMonth() && date.getDay() >= 1 && date.getDay() <= 5 && "font-bold text-black dark:text-stone-100")}>
                  {date.getDate()}
                  {key === today && (
                    <span
                      aria-label="今天"
                      className="absolute -bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-green-600"
                    />
                  )}
                </span>
                <span className={cn("mt-1 block max-w-full truncate text-[9px]", festivalLabel(date) ? "text-red-500" : "text-stone-400")}>{festivalLabel(date) || lunarLabel(date)}</span>
                {count > 0 && (
                  <span
                    className="absolute bottom-0.5 right-1 text-[8px] text-green-700"
                    aria-label={`${count} 项待办`}
                  >
                    {"●".repeat(Math.min(count, 3))}
                    {count > 3 ? ` +${count - 3}` : ""}
                  </span>
                )}
              </button>
            )
          })}</div>}
        </MonthCarousel>
        </div>
      </div>
    </section>
  )
}
