import { HistoryInput } from "@/pages/browser/components/history-input"
import { newTab, shortcuts } from "@/pages/browser/components/index-shared"
import { browserURL } from "@/pages/browser/url"
import { VenetianMask, Globe, Search } from "lucide-react"
import { useState } from "react"
import type { BrowserPageModel } from "@/pages/browser/components/browser-page/hooks/use-browser-page"

/** Site logo for a shortcut tile; falls back to the first letter when the icon cannot load. */
function ShortcutLogo({ src, fallback }: { src: string; fallback: string }) {
  const [failed, setFailed] = useState(false)
  return failed ? <>{fallback}</> : <img alt="" src={src} referrerPolicy="no-referrer" className="size-6 object-contain" onError={() => setFailed(true)} />
}

/** 空白标签页首页 */
export function BrowserHome({ b }: { b: BrowserPageModel }) {
  const { setTabs, setActive, setInput, searchInput, setSearchInput, navigate } = b

  return (
                <div className="browser-home">
                  <div className="browser-logo">
                    {b.incognito ? <VenetianMask size={36} /> : <Globe size={36} />}
                  </div>
                  <h1>{b.incognito ? "无痕浏览" : "Vessel 浏览器"}</h1>
                  <p>{b.incognito ? "不保存浏览历史、账号和密码" : "快速搜索或访问常用网站"}</p>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      navigate(searchInput)
                    }}
                  >
                    <Search size={20} />
                    <HistoryInput
                      onNavigate={(value, newWindow) => {
                        if (newWindow) {
                          const next = { ...newTab(), url: browserURL(value), loading: true }
                          setTabs((current) => [...current, next])
                          setActive(next.id)
                          setInput(null)
                        } else navigate(value)
                      }}
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="none"
                      aria-label="搜索"
                      placeholder="搜索或输入网址，按 Enter 访问"
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                    />
                  </form>
                  <div className="browser-shortcuts">
                    {shortcuts.map((item) => (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() => navigate(item.url)}
                      >
                        <span>{item.favicon ? <ShortcutLogo src={item.favicon} fallback={item.title[0]} /> : item.title[0]}</span>
                        {item.title}
                      </button>
                    ))}
                  </div>
                </div>
  )
}
