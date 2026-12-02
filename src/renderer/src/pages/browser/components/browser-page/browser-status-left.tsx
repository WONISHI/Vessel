import { BrowserExternalDialog } from "./browser-external-dialog"
import { isOpenableUrl } from "@/pages/browser/openable-url"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { ChevronRight, ChevronUp, ExternalLink, Link2, Maximize, Minimize, Search, SlidersHorizontal } from "lucide-react"
import { useMemo, useState } from "react"
import type { BrowserPageModel } from "@/pages/browser/components/browser-page/hooks/use-browser-page"

/** 底部状态栏左侧信息 */
export function BrowserStatusLeft({ b }: { b: BrowserPageModel }) {
  const { toolbarCollapsed, setToolbarCollapsed, browserFullscreen, setBrowserFullscreen, quickControlsEnabled, quickControlsOpen, setQuickControlsOpen, setFindOpen, findInput, setFindPosition, tab } = b
  const buttonClass = "shrink-0 rounded p-1 !bg-transparent text-stone-500 hover:!bg-stone-200 hover:text-stone-800"
  const [confirmOpen, setConfirmOpen] = useState(false)
  const openable = useMemo(() => isOpenableUrl(tab.url), [tab.url])

  return (
            <>
              {!browserFullscreen && <button
                type="button"
                aria-label={toolbarCollapsed ? "展开浏览器工具栏" : "折叠浏览器工具栏"}
                aria-expanded={!toolbarCollapsed}
                onClick={() => setToolbarCollapsed((value) => !value)}
                className={buttonClass}
              >
                {toolbarCollapsed ? <ChevronUp size={13} /> : <ChevronRight size={13} />}
              </button>}
              <button type="button" className={buttonClass} aria-label={browserFullscreen ? "退出全屏" : "全屏"}
                data-title={browserFullscreen ? "退出全屏" : "全屏"} aria-pressed={browserFullscreen}
                onClick={() => setBrowserFullscreen(value => !value)}>
                {browserFullscreen ? <Minimize size={13} /> : <Maximize size={13} />}
              </button>
              {quickControlsEnabled && <button type="button" className={buttonClass}
                aria-label="浏览器快捷操作" data-title="浏览器快捷操作（Ctrl + 空格）"
                aria-keyshortcuts="Control+Space" aria-expanded={quickControlsOpen} onClick={() => setQuickControlsOpen(value => !value)}>
                <SlidersHorizontal size={13} />
              </button>}
              <button
                className="flex shrink-0 items-center gap-1 rounded px-2 py-1 hover:bg-stone-200"
                onClick={() => {
                  setFindPosition(null)
                  setFindOpen(true)
                  requestAnimationFrame(() => findInput.current?.focus())
                }}
              >
                <Search size={13} />
                搜索
              </button>
              <span className="mx-1 h-4 border-l border-stone-300" />
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label="在默认浏览器中打开"
                      disabled={!openable}
                      onClick={() => {
                        if (!openable) return
                        setConfirmOpen(true)
                      }}
                      className="shrink-0 rounded p-1 text-stone-500 hover:bg-stone-200 hover:text-stone-800 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-stone-500"
                    >
                      <ExternalLink size={13} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent
                    side="top"
                    sideOffset={6}
                    className="font-['Plus_Jakarta_Sans',sans-serif] text-xs"
                  >
                    {openable ? "在默认浏览器中打开" : "当前没有可打开的链接"}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="flex min-w-0 max-w-[360px] cursor-default items-center gap-1.5 px-1 font-['Plus_Jakarta_Sans',sans-serif] text-[11.5px] text-stone-500">
                      <Link2
                        size={13}
                        className="shrink-0"
                      />
                      <span className="truncate">{tab.loading ? "正在加载…" : tab.url || "就绪"}</span>
                    </span>
                  </TooltipTrigger>
                  {tab.url ? (
                    <TooltipContent
                      side="top"
                      sideOffset={6}
                      className="max-w-[480px] break-all font-['Plus_Jakarta_Sans',sans-serif] text-xs"
                    >
                      {tab.url}
                    </TooltipContent>
                  ) : null}
                </Tooltip>
              </TooltipProvider>
              <BrowserExternalDialog key={tab.url} url={tab.url} open={confirmOpen} onOpenChange={setConfirmOpen} />
            </>
  )
}
