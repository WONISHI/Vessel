import { Checkbox } from "@/components/ui/checkbox"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { LunarMonthCalendar } from "@/components/lunar-month-calendar"
import { cn } from "@/lib/utils"
import { fromKey, lunarLabel } from "@/pages/todos/calendar"
import TodoTableSection from "@/pages/todos/components/todo-table-section"
import "@/pages/todos/todo-calendar.css"
import type { Todo } from "@vessel/type"
import { CircleCheck, Trash2 } from "lucide-react"
import { useState } from "react"

/** Renders the todo main component. */
export default function TodoMain({
  todos,
  selected,
  month,
  onSelect,
  onMonth,
  onAdd,
  onComplete,
  onDelete,
  busy
}: {
  todos: Todo[]
  selected: string
  month: Date
  onSelect: (date: string) => void
  onMonth: (date: Date) => void
  onAdd: (title: string) => Promise<boolean>
  onComplete: (todo: Todo) => void
  onDelete: (id: number) => void
  busy: boolean
}) {
  const [title, setTitle] = useState("")
  const day = fromKey(selected),
    items = todos.filter((todo) => todo.date === selected)
  return (
    <ScrollArea className="min-h-0 min-w-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block">
      <main className="todo-calendar bg-[#faf9f7] p-5">
        <Breadcrumb>
          <BreadcrumbList className="text-xs">
            <BreadcrumbItem>首页</BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>待办日历</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="todo-calendar-layout mt-4">
          <LunarMonthCalendar selected={selected} month={month} onSelect={onSelect} onMonth={onMonth} getCount={(key) => todos.filter(todo => todo.date === key).length} />
          <section
            aria-label="当天待办"
            className="space-y-4"
          >
            <p className="todo-date-summary rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-xs text-green-700">
              {day.getMonth() + 1}月{day.getDate()}日 · 周{"日一二三四五六"[day.getDay()]} · 农历{lunarLabel(day, true)}
            </p>
            <div className="rounded-2xl border bg-white overflow-hidden">
              <h2 className="flex items-center gap-2 border-b border-stone-100 px-4 py-3 text-sm font-semibold">
                <CircleCheck className="size-4 text-green-700" />
                {day.getMonth() + 1}月{day.getDate()}日的待办
                <span className="ml-auto rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-500">{items.length}</span>
              </h2>
              <form
                className="flex gap-2 px-4 pt-4"
                onSubmit={async (event) => {
                  event.preventDefault()
                  if (await onAdd(title)) setTitle("")
                }}
              >
                <Input
                  className="!h-8 min-w-0 !text-xs"
                  aria-label="待办内容"
                  placeholder="输入待办，回车添加"
                  maxLength={1000}
                  value={title}
                  disabled={busy}
                  onChange={(event) => setTitle(event.target.value)}
                />
                <Button
                  disabled={busy || !title.trim()}
                  type="submit"
                  className="h-8 px-3 text-xs bg-green-700 !text-white hover:bg-green-800"
                >
                  添加
                </Button>
              </form>
              {!items.length && <p className="px-4 py-8 text-center text-xs text-stone-400">这一天还没有待办</p>}
              <ul className="max-h-96 overflow-y-auto px-4 py-3 space-y-2">
                {items.map((todo) => (
                  <li
                    key={todo.id}
                    className="flex items-start gap-2 border-b py-2"
                  >
                    <Checkbox
                      aria-label={`完成：${todo.title}`}
                      checked={todo.completed}
                      disabled={busy}
                      onCheckedChange={() => onComplete(todo)}
                      className="mt-1"
                    />
                    <span className={cn("min-w-0 flex-1 break-words text-xs", todo.completed && "text-stone-400 line-through")}>{todo.title}</span>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-6 text-stone-400 hover:bg-green-700 active:bg-green-800 hover:!text-white active:!text-white"
                      disabled={busy}
                      aria-label={`删除：${todo.title}`}
                      onClick={() => onDelete(todo.id)}
                    >
                      <Trash2 className="!size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>
        <TodoTableSection />
      </main>
    </ScrollArea>
  )
}
