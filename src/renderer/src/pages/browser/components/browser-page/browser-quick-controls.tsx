import * as Dialog from "@radix-ui/react-dialog"
import { BrowserFavicon } from "@/components/browser-favicon"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { toast } from "@/components/ui/sonner"
import { ArrowRight, Check, ChevronLeft, ChevronRight, ExternalLink, Globe, GripVertical, Layers, Minimize, PanelTopOpen, Plus, Search, VenetianMask, X } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { BrowserNavigationButtons } from "./browser-navigation-buttons"
import { BrowserElementPickerButton } from "./browser-element-picker-button"
import { siteAccentStyle } from "@/pages/browser/favicon-color"
import type { BrowserPageModel } from "./hooks/use-browser-page"
import { useQuickControlsDrag } from "./hooks/use-quick-controls-drag"
import "./browser-quick-controls.css"
import { detachResourceBrowser, type ContentBounds } from "@/features/resource-browser/state"

export function BrowserQuickControls({ b, bounds }: { b: BrowserPageModel; bounds?: ContentBounds | null }) {
  const { tab, tabs, add, setActive, setInput, navigate, browserFullscreen, setBrowserFullscreen, setToolbarCollapsed, setQuickControlsOpen, addressResetVersion } = b
  const [draft, setDraft] = useState<{ tabId: string; version: number; value: string | null }>({ tabId: tab.id, version: addressResetVersion, value: null })
  if (draft.tabId !== tab.id) setDraft({ tabId: tab.id, version: addressResetVersion, value: null })
  const address = draft.version === addressResetVersion ? draft.value ?? tab.url : tab.url
  const [showTabs, setShowTabs] = useState(false)
  const [addressFocused, setAddressFocused] = useState(false)
  const [switchingWindow, setSwitchingWindow] = useState(false)
  const windowSwitchPending = useRef(false)
  const { panelRef, dragging, onPointerDown: startDrag, style: dragStyle } = useQuickControlsDrag(bounds)
  const field = useRef<HTMLInputElement>(null)
  const restoringAddressFocus = useRef(false)
  const previousFocus = useRef(document.activeElement)
  const previousTab = useRef(tab.id)
  const focusAddress = useCallback(() => {
    // Refocusing after navigation must not reopen the just-dismissed tab list.
    restoringAddressFocus.current = true
    try {
      field.current?.focus({ preventScroll: true })
      field.current?.select()
    } finally { restoringAddressFocus.current = false }
  }, [])
  const activeIndex = tabs.findIndex(item => item.id === tab.id)
  const selectTab = (id: string) => {
    setActive(id)
    setInput(null)
    setDraft({ tabId: id, version: addressResetVersion, value: null })
    setShowTabs(false)
    requestAnimationFrame(focusAddress)
  }
  const switchTab = (direction: -1 | 1) => {
    const target = activeIndex < 0 ? undefined : tabs[activeIndex + direction]
    if (target) selectTab(target.id)
  }
  const exitEmbedded = async () => {
    setShowTabs(false)
    detachResourceBrowser()
    try { await b.router.push("/browser") }
    catch (error) { toast.error("退出内嵌失败", { description: String(error) }) }
  }
  const enterPrivateWindow = async () => {
    if (windowSwitchPending.current) return
    windowSwitchPending.current = true
    setSwitchingWindow(true)
    try {
      await b.enterIncognito()
      setInput(null)
      setShowTabs(false)
      requestAnimationFrame(focusAddress)
    } catch (error) {
      toast.error("切换无痕浏览器失败", { description: String(error) })
    } finally {
      windowSwitchPending.current = false
      setSwitchingWindow(false)
    }
  }
  useLayoutEffect(() => {
    if (previousTab.current !== tab.id) {
      previousTab.current = tab.id
      previousFocus.current = b.views.current.get(tab.id) ?? null
    }
    focusAddress()
  }, [tab.id, b.views, focusAddress])
  // Repeated fullscreen search requests refocus the existing palette without losing its draft.
  useEffect(() => {
    window.addEventListener("vessel-browser-open-quick-controls", focusAddress)
    return () => window.removeEventListener("vessel-browser-open-quick-controls", focusAddress)
  }, [focusAddress])

  return <Dialog.Root open modal={false}>
    <Dialog.Portal>
      {showTabs && <div data-browser-quick-controls-dismiss="" className="browser-quick-controls-dismiss"
        onPointerDown={event => { event.preventDefault(); setShowTabs(false) }} />}
      <Dialog.Content
        ref={panelRef}
        className="browser-quick-controls"
        style={{ ...siteAccentStyle(tab.faviconColor), ...(bounds ? { left: bounds.left + bounds.width / 2, top: bounds.top + 16, width: Math.min(640, Math.max(0, bounds.width - 40)) } : {}), ...dragStyle }}
        data-dragging={dragging || undefined}
        onPointerDownCapture={event => {
          const target = event.target
          if (target instanceof Element && target !== field.current && !target.closest(".browser-quick-controls-tabs, [data-browser-quick-tabs-toggle]")) setShowTabs(false)
        }}
        // Keep the toolbar open until its explicit close button is clicked.
        onFocusOutside={event => event.preventDefault()}
        onPointerDownOutside={event => event.preventDefault()}
        onEscapeKeyDown={event => { event.preventDefault(); setShowTabs(false) }}
        onOpenAutoFocus={event => {
          event.preventDefault()
          focusAddress()
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          const previous = previousFocus.current
          if (previous instanceof HTMLElement && previous.isConnected && !previous.closest("[inert], [hidden]") && document.activeElement === document.body) previous.focus({ preventScroll: true })
        }}
      >
        <Dialog.Title className="sr-only">浏览器快捷操作</Dialog.Title>
        <Dialog.Description className="sr-only">输入网址、搜索网页或切换已打开的标签页</Dialog.Description>
        <div className="browser-quick-controls-bar">
          <div className="browser-quick-controls-actions" role="group" aria-label="标签页切换">
            <Button type="button" variant="ghost" size="icon" aria-label="上一个标签页" data-title="上一个标签页"
              disabled={activeIndex <= 0} onClick={() => switchTab(-1)}><ChevronLeft /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label="下一个标签页" data-title="下一个标签页"
              disabled={activeIndex < 0 || activeIndex >= tabs.length - 1} onClick={() => switchTab(1)}><ChevronRight /></Button>
          </div>
          <div className="browser-quick-controls-actions">
            <BrowserNavigationButtons b={b} />
          </div>
          <form className="browser-quick-controls-address"
            onSubmit={event => {
              event.preventDefault()
              const value = address.trim()
              if (!value) return
              navigate(value)
              setDraft({ tabId: tab.id, version: addressResetVersion, value: null })
              setShowTabs(false)
              requestAnimationFrame(focusAddress)
            }}>
            <span className="browser-quick-controls-site-icon" aria-hidden="true">
              <span style={{ display: addressFocused && showTabs ? "none" : "inline-flex" }}><BrowserFavicon url={tab.url} favicon={tab.favicon} /></span>
              {addressFocused && showTabs && <Search />}
            </span>
            <input ref={field} aria-label="搜索或输入网址" placeholder="搜索或输入网址" value={address}
              onFocus={() => { setAddressFocused(true); if (!restoringAddressFocus.current) setShowTabs(true) }}
              onBlur={() => setAddressFocused(false)} onPointerDown={() => setShowTabs(true)}
              autoComplete="off" spellCheck={false} onChange={event => setDraft({ tabId: tab.id, version: addressResetVersion, value: event.target.value })}
              />
            <Button type="submit" variant="ghost" size="icon" aria-label="打开地址" disabled={!address.trim()}>
              <ArrowRight />
            </Button>
          </form>
          <div className="browser-quick-controls-actions">
            <Button type="button" variant="ghost" size="icon" className="browser-quick-controls-drag-handle"
              aria-label="移动搜索栏" data-title="长按拖动搜索栏" aria-pressed={dragging}
              onPointerDown={startDrag} onClick={focusAddress}><GripVertical aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" aria-label="查看标签页" data-title="查看标签页" aria-expanded={showTabs} data-browser-quick-tabs-toggle=""
              onClick={() => setShowTabs(value => !value)}><Layers /></Button>
            <BrowserElementPickerButton b={b} />
            {bounds ? <Button variant="ghost" size="icon" aria-label="退出内嵌" data-title="退出内嵌，回到浏览器" onClick={() => { void exitEmbedded() }}><ExternalLink /></Button> : <Button variant="ghost" size="icon" aria-label={browserFullscreen ? "退出全屏" : "展开搜索栏"} data-title={browserFullscreen ? "退出全屏" : "展开搜索栏"}
              onClick={() => {
                if (browserFullscreen) setBrowserFullscreen(false)
                else setToolbarCollapsed(false)
              }}>{browserFullscreen ? <Minimize /> : <PanelTopOpen />}</Button>}
            <Button variant="ghost" size="icon" aria-label="关闭快捷操作" data-title="关闭快捷操作" onClick={() => setQuickControlsOpen(false)}><X /></Button>
          </div>
        </div>
        {showTabs && <section aria-label="已打开的标签页" className="browser-quick-controls-tabs">
          <div className="browser-quick-controls-heading">
            <span>{b.incognito ? "已打开的无痕标签页" : "已打开的标签页"}</span>
            <Button variant="ghost" size="icon" aria-label="新增标签页" onClick={() => { add(); setShowTabs(false) }}><Plus /></Button>
          </div>
          <ScrollArea className="browser-quick-controls-list">
            {tabs.map(item => <button key={item.id} type="button" aria-current={item.id === tab.id ? "page" : undefined}
              onClick={() => selectTab(item.id)}
              className="browser-quick-controls-tab">
              <span className="flex size-4 shrink-0"><BrowserFavicon url={item.url} favicon={item.favicon} frozen={item.frozen} /></span>
              <span className="browser-quick-controls-tab-copy">
                <span className="browser-quick-controls-tab-title">{item.title || "新标签页"}</span>
                {item.url && <span className="browser-quick-controls-tab-url">{item.url.replace(/^https?:\/\//i, "")}</span>}
              </span>
              {item.id === tab.id && <Check aria-hidden="true" />}
            </button>)}
          </ScrollArea>
          {b.privateWindow && <div className="browser-quick-controls-footer" role="group" aria-label="浏览器窗口">
            {b.incognito && <button type="button" className="browser-quick-controls-tab" disabled={switchingWindow} onClick={() => {
              b.switchUserWindow()
              setInput(null)
              setShowTabs(false)
              requestAnimationFrame(focusAddress)
            }}><Globe aria-hidden="true" /><span className="browser-quick-controls-tab-title">返回普通浏览器</span></button>}
            <button type="button" className="browser-quick-controls-tab" aria-label="无痕浏览器" aria-pressed={b.incognito}
              disabled={switchingWindow} onClick={() => { void enterPrivateWindow() }}>
              <VenetianMask aria-hidden="true" />
              <span className="browser-quick-controls-tab-copy"><span className="browser-quick-controls-tab-title">无痕浏览器</span><span className="browser-quick-controls-private-count">{b.privateWindow.tabs.length} 个标签</span></span>
              {b.incognito && <Check aria-hidden="true" />}
            </button>
          </div>}
        </section>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
