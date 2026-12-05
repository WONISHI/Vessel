import { useGitViewState } from "../view-state"
import { HistoryGraphCarousel } from "./history-graph-carousel"
import { historyGraphStyles } from "./history-diagram-data"
import { ArrowDown, ArrowUp, CloudCheck, GalleryHorizontalEnd } from "lucide-react"
import type { GitPageModel } from "../hooks/use-git-page"

/** 所有图样共享同一份仓库数据/选中提交，切换只改变绘图方式。 */
export function GitHistoryList({ g }: { g: GitPageModel }) {
  const { branches, branchCommitTotal, historyScope, setHistoryScope, aheadCount, branchSyncedTotal, behindCount } = g
  const [style, setStyle] = useGitViewState(g.repoPath, "historyGraphStyle")
  const currentStyle = historyGraphStyles.findIndex((item) => item.id === style)
  return (
    <>
      <div className="git-history-toolbar flex shrink-0 items-center justify-between border-b border-stone-200 dark:border-stone-800 bg-stone-50/90 dark:bg-[#20242a] px-3 py-1.5 text-xs text-stone-600 dark:text-stone-300">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">显示分支:</span>
          <div className="git-scope-pill inline-flex rounded-md border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-[#1c2025] p-0.5">
            <button
              type="button"
              data-scope-active={historyScope === "all"}
              onClick={() => setHistoryScope("all")}
              className={`rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors ${historyScope === "all" ? "bg-white text-stone-900 shadow-xs dark:bg-[#2d333b] dark:text-stone-100 dark:shadow-none" : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"}`}
            >
              所有分支
            </button>
            <button
              type="button"
              data-scope-active={historyScope === "current"}
              onClick={() => setHistoryScope("current")}
              className={`rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors ${historyScope === "current" ? "bg-white text-stone-900 shadow-xs dark:bg-[#2d333b] dark:text-stone-100 dark:shadow-none" : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"}`}
            >
              当前分支 {branches.current ? `(${branches.current})` : ""}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
          {branchSyncedTotal > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-stone-100 dark:bg-stone-800 px-2 py-0.5 text-[11px] font-medium text-stone-600 dark:text-stone-300"
              data-title={`远程仓库已同步 ${branchSyncedTotal} 次提交`}
            >
              <CloudCheck className="size-3 text-stone-500 dark:text-stone-400" />
              <span>远程已同步 {branchSyncedTotal} 次</span>
            </span>
          )}
          {aheadCount > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-orange-100 dark:bg-orange-500/20 px-2 py-0.5 text-[11px] font-medium text-orange-700 dark:text-orange-400"
              data-title={`${aheadCount} 次提交未推送到远程仓库`}
            >
              <ArrowUp className="size-3 text-orange-600 dark:text-orange-400 stroke-[2.2]" />
              <span>{aheadCount} 个未推送</span>
            </span>
          )}
          {behindCount > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-blue-100 dark:bg-blue-500/20 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-400"
              data-title={`远程仓库有 ${behindCount} 次提交待拉取到本地`}
            >
              <ArrowDown className="size-3 text-blue-600 dark:text-blue-400 stroke-[2.2]" />
              <span>{behindCount} 个待拉取</span>
            </span>
          )}
          <span
            className="text-stone-400 dark:text-stone-500"
            data-title={`提交总数: ${branchCommitTotal} 次（远程已同步: ${branchSyncedTotal} 次，未推送到远程: ${aheadCount} 次${behindCount > 0 ? `，待拉取: ${behindCount} 次` : ""}）`}
          >
            共 {branchCommitTotal} 次提交
          </span>
          <button
            type="button"
            aria-label={`切换提交树样式：${historyGraphStyles[currentStyle].label}`}
            data-title={`切换提交树样式（${currentStyle + 1}/3）`}
            onClick={() => setStyle(historyGraphStyles[(currentStyle + 1) % historyGraphStyles.length].id)}
            className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
          >
            <GalleryHorizontalEnd className="size-3.5" />
            {historyGraphStyles[currentStyle].label}
          </button>
        </div>
      </div>

      <HistoryGraphCarousel
        key={g.repoPath}
        g={g}
        style={style}
        onStyleChange={setStyle}
      />
    </>
  )
}
