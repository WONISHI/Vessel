import * as Dialog from "@radix-ui/react-dialog"
import { BrowserFavicon } from "@/components/browser-favicon"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { ArrowRight, Check, Layers, Minimize, PanelTopOpen, Plus, Search, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { BrowserNavigationButtons } from "./browser-navigation-buttons"
import { siteAccentStyle } from "@/pages/browser/favicon-color"
import type { BrowserPageModel } from "./hooks/use-browser-page"
import "./browser-quick-controls.css"

export function BrowserQuickControls({ b }: { b: BrowserPageModel }) {
  const { tab, tabs, add, setActive, setInput, navigate, browserFullscreen, setBrowserFullscreen, setToolbarCollapsed, setQuickControlsOpen } = b
  const [draft, setDraft] = useState<string | null>(null)
  const address = draft ?? tab.url
  const [showTabs, setShowTabs] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const previousFocus = useRef(document.activeElement)
  const close = () => setQuickControlsOpen(false)
  const focusAddress = useCallback(() => {
    field.current?.focus({ preventScroll: true })
    field.current?.select()
  }, [])
  // Repeated fullscreen search requests refocus the existing palette without losing its draft.
  useEffect(() => {
    window.addEventListener("vessel-browser-open-quick-controls", focusAddress)
    return () => window.removeEventListener("vessel-browser-open-quick-controls", focusAddress)
  }, [focusAddress])

  return <Dialog.Root open onOpenChange={setQuickControlsOpen} modal={false}>
    <Dialog.Portal>
      <Dialog.Content
        className="browser-quick-controls"
        style={siteAccentStyle(tab.faviconColor)}
        // Opening from a menu or native guest can deliver a late focusout after autofocus.
        // Keep the nonmodal palette open on focus changes; outside pointer clicks and Esc
        // still dismiss through Radix, without a timer that would swallow real user clicks.
        onFocusOutside={event => event.preventDefault()}
        onOpenAutoFocus={event => {
          event.preventDefault()
          focusAddress()
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          const previous = previousFocus.current
          if (previous instanceof HTMLElement && previous.isConnected && document.activeElement === document.body) previous.focus({ preventScroll: true })
        }}
      >
        <Dialog.Title className="sr-only">浏览器快捷操作</Dialog.Title>
        <Dialog.Description className="sr-only">输入网址、搜索网页或切换已打开的标签页</Dialog.Description>
        <div className="browser-quick-controls-bar">
          <div className="browser-quick-controls-actions">
            <BrowserNavigationButtons b={b} />
          </div>
          <form className="browser-quick-controls-address"
            onSubmit={event => {
              event.preventDefault()
              const value = address.trim()
              if (!value) return
              navigate(value)
              close()
            }}>
            <Search aria-hidden="true" />
            <input ref={field} aria-label="搜索或输入网址" placeholder="搜索或输入网址" value={address}
              autoComplete="off" spellCheck={false} onChange={event => setDraft(event.target.value)}
              />
            <Button type="submit" variant="ghost" size="icon" aria-label="打开地址" disabled={!address.trim()}>
              <ArrowRight />
            </Button>
          </form>
          <div className="browser-quick-controls-actions">
            <Button variant="ghost" size="icon" aria-label="查看标签页" data-title="查看标签页" aria-expanded={showTabs}
              onClick={() => setShowTabs(value => !value)}><Layers /></Button>
            <Button variant="ghost" size="icon" aria-label={browserFullscreen ? "退出全屏" : "展开搜索栏"} data-title={browserFullscreen ? "退出全屏" : "展开搜索栏"}
              onClick={() => {
                if (browserFullscreen) setBrowserFullscreen(false)
                else setToolbarCollapsed(false)
                close()
              }}>{browserFullscreen ? <Minimize /> : <PanelTopOpen />}</Button>
            <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="关闭快捷操作" data-title="关闭快捷操作（Esc）"><X /></Button></Dialog.Close>
          </div>
        </div>
        {showTabs && <section aria-label="已打开的标签页" className="browser-quick-controls-tabs">
          <div className="browser-quick-controls-heading">
            <span>已打开的标签页</span>
            <Button variant="ghost" size="icon" aria-label="新增标签页" data-title="新增标签页" onClick={() => { add(); close() }}><Plus /></Button>
          </div>
          <ScrollArea className="browser-quick-controls-list">
            {tabs.map(item => <button key={item.id} type="button" aria-current={item.id === tab.id ? "page" : undefined}
              onClick={() => { setActive(item.id); setInput(null); close() }}
              className="browser-quick-controls-tab" data-title={item.title ? `${item.title}\n${item.url}` : item.url}>
              <span className="flex size-4 shrink-0"><BrowserFavicon url={item.url} favicon={item.favicon} frozen={item.frozen} /></span>
              <span className="browser-quick-controls-tab-copy">
                <span className="browser-quick-controls-tab-title">{item.title || "新标签页"}</span>
                {item.url && <span className="browser-quick-controls-tab-url">{item.url.replace(/^https?:\/\//i, "")}</span>}
              </span>
              {item.id === tab.id && <Check aria-hidden="true" />}
            </button>)}
          </ScrollArea>
        </section>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
