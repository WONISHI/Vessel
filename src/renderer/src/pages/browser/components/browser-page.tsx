import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import type { CSSProperties } from "react"
import type { ContentBounds } from "@/features/resource-browser/state"
import { siteAccentStyle } from "@/pages/browser/favicon-color"
import { BrowserContextMenu } from "./browser-page/browser-context-menu"
import { browserTabAction } from "@/pages/browser/tab-state"
import { NavigationNotice } from "@/pages/browser/components/browser-page/navigation-notice"
import { BrowserLoading } from "./browser-page/browser-loading"
import ActivityBar from "@/components/layout/activity-bar/index"
import Layout from "@/components/layout/index"
import { ResizableSplit } from "@/components/ui/resizable-split"
import { StatusBar } from "@/components/ui/status-bar"
import { BookmarkBar } from "@/pages/browser/components/bookmark-bar"
import { BrowserGuestViews } from "./browser-page/browser-guest-views"
import { DeviceToolbar } from "@/pages/browser/components/tools"
import { ZoomIn } from "lucide-react"
import { toast } from "sonner"
import { useBrowserPage } from "@/pages/browser/components/browser-page/hooks/use-browser-page"
import { BrowserTabs } from "@/pages/browser/components/browser-page/browser-tabs"
import { BrowserToolbar } from "@/pages/browser/components/browser-page/browser-toolbar"
import { BrowserDevtoolsPane } from "@/pages/browser/components/browser-page/browser-devtools-pane"
import { BrowserFindBar } from "@/pages/browser/components/browser-page/browser-find-bar"
import { SplitTabPicker } from "@/pages/browser/components/browser-page/split-tab-picker"
import { BrowserHome } from "@/pages/browser/components/browser-page/browser-home"
import { BrowserFrozenPage } from "@/pages/browser/components/browser-page/browser-frozen-page"
import { BrowserStatusLeft } from "@/pages/browser/components/browser-page/browser-status-left"
import { BrowserQuickControls } from "@/pages/browser/components/browser-page/browser-quick-controls"

/** Renders the browser page component. */
export function BrowserPage({ visible = true, standalone = false, embedded = false, moving = false, contentBounds }: { visible?: boolean; standalone?: boolean; embedded?: boolean; moving?: boolean; contentBounds?: ContentBounds | null }) {
  const b = useBrowserPage(visible, embedded, moving)
  const { router, deviceViewport, setDeviceViewport, toolbarCollapsed, deviceMode, setDeviceMode, findOpen, consoleWidth, setConsoleWidth, consoleHeight, setConsoleHeight, devtoolsOpen, dock, bookmarks, removeBookmark, resetBookmarks, importBookmarks, bookmarkLayout, editBookmarkLayout, views, tab, navigate, zoom, split, allTabs, tabs, splitPair, pickSplitTab, closeSplit } = b
  const activeSide = split ? (tab.id === split.left ? 0 : 1) : -1
  const mateId = split ? (activeSide === 0 ? split.right : split.left) : undefined
  // Split panes are separate rounded cards: 6px outer padding and an 8px gap, mirrored by the overlays below.
  const sideStyle = (side: number): CSSProperties => (side < 0 ? { top: 0, bottom: 0, left: 0, right: 0 } : side === 0 ? { top: 0, bottom: 6, left: 6, right: "calc(50% + 4px)" } : { top: 0, bottom: 6, left: "calc(50% + 4px)", right: 6 })
  const paneStyle = sideStyle(activeSide)
  const matePaneStyle = sideStyle(activeSide === 0 ? 1 : 0)
  const pickerTab = split && splitPair ? tabs.find((item) => item.id === splitPair.right && item.picker) : undefined
  const hideToolbar = toolbarCollapsed || b.browserFullscreen
  const verticalDock = dock === "top" || dock === "bottom"

  return (
    <Layout
      sidebarEnabled={!embedded && !standalone}
      aside={
        !standalone && !embedded && <ActivityBar
          activity="browser"
          onActivityChange={(item) => {
            if (item !== "browser") void router.push(item === "tools" ? "/devtools" : item === "files" ? "/editor" : `/${item}`)
          }}
        />
      }
    >
      <main className="vessel-browser flex min-w-0 flex-1 flex-col overflow-hidden font-sans" style={siteAccentStyle(tab.faviconColor)}>
        {/* Keep tabs mounted: fullscreen must still animate after the toolbar was already folded. */}
        <div className="browser-toolbar-collapse browser-tabs-collapse relative shrink-0" data-collapsed={b.browserFullscreen} aria-hidden={b.browserFullscreen} inert={b.browserFullscreen}>
          <div className="browser-toolbar-collapse-inner"><BrowserTabs b={b} /></div>
        </div>
        <div className="browser-toolbar-collapse relative shrink-0" data-collapsed={hideToolbar} aria-hidden={hideToolbar} inert={hideToolbar}>
          <div className="browser-toolbar-collapse-inner">
            <BrowserToolbar b={b} visible={visible} />
            <Collapsible open={b.bookmarksVisible}>
              <CollapsibleContent className="browser-bookmarks-collapse" aria-hidden={!b.bookmarksVisible} inert={!b.bookmarksVisible}>
              <BookmarkBar
              items={bookmarks}
              discoverIcons={!b.incognito}
              onIconResolved={b.rememberBookmarkIcon}
              onNavigate={navigate}
              onOpenNewTab={(url) => browserTabAction("new", undefined, url)}
              onRemove={removeBookmark}
              onReset={resetBookmarks}
              onImport={importBookmarks}
              layout={bookmarkLayout}
              onLayoutChange={editBookmarkLayout}
              siteColor={tab.faviconColor}
            />
              </CollapsibleContent>
            </Collapsible>
          </div>
        </div>
        {deviceMode && (
          <DeviceToolbar
            siteColor={tab.faviconColor}
            onViewport={setDeviceViewport}
            guest={() => views.current.get(tab.id)}
            tabId={tab.id}
            onClose={() => setDeviceMode(false)}
          />
        )}
        <div className={`browser-content dock-${dock}`}>
          <ResizableSplit
            paneOpen={devtoolsOpen && Boolean(tab.url) && !tab.frozen}
            side={dock === "detached" ? "detached" : dock === "left" ? "left" : dock === "right" ? "right" : dock === "top" ? "top" : "bottom"}
            size={verticalDock ? consoleHeight : consoleWidth}
            min={verticalDock ? 180 : 280}
            max={verticalDock ? window.innerHeight * 0.7 : window.innerWidth * 0.7}
            label={verticalDock ? "调整控制台高度" : "调整网页控制台宽度"}
            onResize={(value) => {
              if (verticalDock) {
                setConsoleHeight(value)
                localStorage.setItem("browser-console-height", String(value))
              } else {
                setConsoleWidth(value)
                localStorage.setItem("browser-console-width", String(value))
              }
            }}
            pane={
              tab.url && !tab.frozen && (dock !== "detached" || devtoolsOpen) ? (
                <BrowserDevtoolsPane b={b} />
              ) : undefined
            }
          >
            <div className="relative h-full min-h-0 min-w-0 flex-1 bg-white">
              <BrowserContextMenu key={tab.id} b={b} visible={visible} />
              <NavigationNotice />
              <div className={deviceMode && tab.url ? "device-preview-surface absolute inset-0 overflow-auto p-7" : "absolute inset-0"}>
                <div style={deviceMode && tab.url ? { width: deviceViewport.width + 2, height: deviceViewport.height + 2, margin: "0 auto" } : { width: "100%", height: "100%" }}>
                  <div
                    aria-label={deviceMode ? "设备预览边框" : undefined}
                    style={
                      deviceMode && tab.url
                        ? { width: deviceViewport.width, height: deviceViewport.height, boxSizing: "content-box", border: "1px solid #d6d3d1", borderRadius: 4, boxShadow: "0 8px 32px #0000001a, 0 2px 8px #0000000a", background: "white", overflow: "hidden" }
                        : { width: "100%", height: "100%" }
                    }
                  >
                    <div
                      aria-label={deviceMode ? "设备预览内容" : undefined}
                      data-split={split ? "" : undefined}
                      style={deviceMode && tab.url ? { width: deviceViewport.width, height: deviceViewport.height, transform: `scale(${deviceViewport.scale})`, transformOrigin: "top left", display: "flex" } : { width: "100%", height: "100%", display: "flex" }}
                    >
                      <BrowserGuestViews b={b} visible={visible} interactive={!moving} />
                    </div>
                  </div>
                </div>
              </div>
              {split && mateId && !pickerTab && !views.current.has(mateId) && !allTabs.find((item) => item.id === mateId)?.url && <div className="absolute inset-y-0 z-[4]" style={matePaneStyle} onMouseDown={() => b.setActive(mateId)} />}
              {split && pickerTab && splitPair && (
                <div className="absolute z-[8] overflow-hidden rounded-lg border border-stone-200 dark:border-white/10" style={sideStyle(1)}>
                  <SplitTabPicker tabs={tabs.filter((item) => item.id !== splitPair.left && !item.picker)} onPick={pickSplitTab} onNew={() => pickSplitTab()} onClose={closeSplit} />
                </div>
              )}
              <div className={`pointer-events-none absolute [&>*]:pointer-events-auto ${split ? "overflow-hidden rounded-lg" : ""}`} style={paneStyle}>
              {tab.frozen && <BrowserFrozenPage tab={tab} onResume={() => b.setActive(tab.id)} />}
              {tab.devError && <div role="alert" className="absolute inset-x-4 top-4 z-40 max-h-[50%] overflow-auto rounded-lg border border-red-300 bg-background p-4 text-foreground shadow-lg">
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-sm text-red-600">本地开发页面出现错误</strong>
                  <button type="button" aria-label="关闭开发错误提示" onClick={() => b.update(tab.id, { devError: undefined })}>×</button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">开发服务连接断开或页面脚本加载失败。请检查开发服务及代码，修复后刷新页面。</p>
                <details className="mt-2" open>
                  <summary className="cursor-pointer text-xs">错误详情</summary>
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{tab.devError}</pre>
                </details>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="rounded border px-3 py-1 text-xs" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(`本地开发页面出现错误\n页面地址：${tab.url}\n\n${tab.devError}`)
                      toast.success("错误信息已复制")
                    } catch {
                      toast.error("复制失败，请重试")
                    }
                  }}>复制错误</button>
                  <button type="button" className="rounded border px-3 py-1 text-xs" onClick={() => b.reloadTab(tab.id)}>重新加载页面</button>
                  <button type="button" className="rounded border px-3 py-1 text-xs" onClick={() => b.setDevtoolsOpen(true)}>打开浏览器控制台</button>
                </div>
              </div>}

              {findOpen && (
                <BrowserFindBar b={b} />
              )}

              {tab.loading && !tab.ready && (
                <div
                  className="browser-page-loading"
                  role="status"
                  aria-label="正在加载页面"
                >
                  <div className="browser-loading-bar" />
                  <BrowserLoading url={tab.url} />
                </div>
              )}
              {tab.loading && tab.ready && (
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 z-[220] h-1"
                  role="status"
                  aria-label="正在加载页面"
                >
                  <div className="browser-loading-bar" />
                </div>
              )}
              {!tab.url && !tab.picker && (
                <BrowserHome b={b} />
              )}
              {tab.error && (
                <div
                  role="alert"
                  className="absolute inset-x-4 top-4 break-words rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                >
                  {tab.error}
                  <button
                    className="ml-4 underline"
                    onClick={() => navigate(tab.url)}
                  >
                    重试
                  </button>
                </div>
              )}
              </div>
            </div>
          </ResizableSplit>
        </div>
        {!embedded && <StatusBar
          className="browser-shared-status"
          left={
            <BrowserStatusLeft b={b} />
          }
          after={
            <button
              data-title="恢复 100% 缩放"
              aria-label="恢复页面缩放"
              className="ml-2 flex shrink-0 items-center gap-1 border-l border-stone-300 px-2 py-1 hover:bg-stone-200"
              onClick={() => zoom(1 - tab.zoom)}
            >
              <ZoomIn size={13} />
              {Math.round(tab.zoom * 100)}%
            </button>
          }
        />}
        {b.quickControlsOpen && !moving && <BrowserQuickControls b={b} bounds={contentBounds} />}
      </main>
    </Layout>
  )
}
