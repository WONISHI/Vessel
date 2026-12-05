import { GitBranch, Tag } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"

/** Fixed-height graph rows show one readable ref; the popover keeps every full name accessible. */
export function HistoryCommitRefs({ refs, currentBranch }: { refs: string[]; currentBranch: string }) {
  const unique = new Map<string, { name: string; tag: boolean; current: boolean }>()
  for (const ref of refs) {
    if (ref === "HEAD") continue
    const item = { name: ref.replace(/^HEAD -> /, "").replace(/^tag:\s*/, ""), tag: ref.startsWith("tag:"), current: ref.startsWith("HEAD -> ") }
    const key = `${item.tag}:${item.name}`
    const previous = unique.get(key)
    if (previous) previous.current ||= item.current
    else unique.set(key, item)
  }
  const items = [...unique.values()].sort((a, b) => Number(b.current || (!b.tag && b.name === currentBranch)) - Number(a.current || (!a.tag && a.name === currentBranch)))
  if (!items.length) return null
  const primary = items[0]
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" className="history-ref-trigger" aria-label={`查看此提交的 ${items.length} 个分支或标签`}
        title={items.map(item => item.name).join("\n")}
        onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        <span className={primary.tag ? "history-table-tag" : "history-table-branch"}>{primary.name}</span>
        {items.length > 1 && <span className="history-ref-count">+{items.length - 1}</span>}
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" sideOffset={4} className="history-ref-popover w-48 max-w-[calc(100vw-24px)] rounded-md p-0"
      aria-label="此提交的完整分支和标签" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <div className="border-b px-2 py-1 text-[10px] leading-4 font-medium">分支 / 标签 <span className="text-muted-foreground">（{items.length}）</span></div>
      <ScrollArea className="max-h-40 [&_[data-radix-scroll-area-viewport]]:max-h-40 [&_[data-radix-scroll-area-viewport]>div]:!block">
        <ul className="p-1">
          {items.map(item => <li key={`${item.tag}:${item.name}`} className="flex min-w-0 items-start gap-1.5 rounded px-1 py-0.5 text-[11px] leading-4">
            {item.tag ? <Tag className="mt-0.5 size-3 shrink-0 text-amber-600" /> : <GitBranch className="mt-0.5 size-3 shrink-0 text-blue-600" />}
            <span className="min-w-0 flex-1 break-all whitespace-normal">{item.name}</span>
            {item.current && <span className="shrink-0 text-[9px] text-green-700 dark:text-green-400">当前检出</span>}
          </li>)}
        </ul>
      </ScrollArea>
    </PopoverContent>
  </Popover>
}
