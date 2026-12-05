import { Check, FolderOpen, Globe, Layers, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { attachResourceBrowser, detachResourceBrowser, finishBrowserDrag, finishResourceLayerMotion, getResourceBrowser, isResourceBrowserDrag, LAYER_MOTION_DURATION, setResourceContent, showResourceLayer, useResourceBrowser, type ResourceLayer } from "./state"
import "./style.css"
import { BrowserDragPreview } from "./drag-preview"

export const LAYER_HOVER_DELAY = 3000
export const LAYER_BOOKMARK_HIDE_DELAY = 300

/** The host covers the document tabs and editor, leaving the project tree intact. */
export function ResourceBrowserContent({ active, children }: { active: boolean; children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const state = useResourceBrowser()
  useLayoutEffect(() => {
    if (!active || !host) return
    const sync = () => {
      const { left, top, width, height } = host.getBoundingClientRect()
      setResourceContent(host, { left, top, width, height })
    }
    sync()
    const observer = new ResizeObserver(sync)
    // Sidebar changes move the host as well as changing its size.
    observer.observe(host)
    window.addEventListener("resize", sync)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", sync)
      if (getResourceBrowser().host === host) setResourceContent(null, null)
    }
  }, [active, host])
  useEffect(() => {
    if (!active) return
    window.addEventListener("dragend", finishBrowserDrag)
    window.addEventListener("blur", finishBrowserDrag)
    return () => { window.removeEventListener("dragend", finishBrowserDrag); window.removeEventListener("blur", finishBrowserDrag); finishBrowserDrag() }
  }, [active])
  const behind = active && state.attached && state.front === "browser"
  return <div ref={setHost} className="resource-browser-content" data-resource-browser-content>
    <ResourceDocumentLayer active={active} behind={behind}>{children}</ResourceDocumentLayer>
    {active && state.dragging && state.dragPointer && state.bounds && <BrowserDragPreview point={state.dragPointer} bounds={state.bounds} />}
    {active && state.bounds && state.dragging && createPortal(<div className="resource-browser-drop" style={state.bounds}
      onDragOver={event => { if (isResourceBrowserDrag(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy" } }}
      onDrop={event => { if (isResourceBrowserDrag(event)) { event.preventDefault(); event.stopPropagation(); attachResourceBrowser() } }}>
      <div><Layers /><strong>在项目内容区叠放浏览器</strong><span>保留左侧项目目录，可随时切换回编辑器</span></div>
    </div>, document.body)}
    {active && state.attached && state.bounds && <LayerBookmarks />}
    {active && state.motion && state.bounds && createPortal(<div className="resource-layer-motion-shield" style={state.bounds} aria-hidden="true" />, document.body)}
  </div>
}

/** A stable, clipped sibling of the browser can change depth without moving the sidebar. */
function ResourceDocumentLayer({ active, behind, children }: { active: boolean; behind: boolean; children: ReactNode }) {
  const { motion, bounds, attached, front } = useResourceBrowser()
  const [container] = useState(() => { const node = document.createElement("div"); node.className = "resource-layer-viewport"; node.dataset.resourceLayerSurface = "resources"; return node })
  const raised = motion && !motion.raised ? motion.from : front
  const order = attached && raised === "resources" ? 3 : 1
  const present = active && (!behind || Boolean(motion))
  useLayoutEffect(() => {
    document.body.appendChild(container)
    return () => container.remove()
  }, [container])
  useLayoutEffect(() => {
    // The portal parent never changes, including while its depth is animated.
    Object.assign(container.style, { display: present && bounds ? "flex" : "none", left: `${bounds?.left ?? 0}px`, top: `${bounds?.top ?? 0}px`, width: `${bounds?.width ?? 0}px`, height: `${bounds?.height ?? 0}px`, zIndex: String(order) })
  }, [container, present, bounds, order])
  return createPortal(<div className="resource-browser-document" data-resource-layer-motion={motion ? motion.from === "resources" ? "outgoing" : "incoming" : undefined}
    inert={behind || Boolean(motion)} aria-hidden={behind || Boolean(motion)}
    style={{ "--resource-layer-duration": `${LAYER_MOTION_DURATION}ms` } as CSSProperties}
    onAnimationEnd={event => { if (event.target === event.currentTarget && motion?.to === "resources") finishResourceLayerMotion(motion.id) }}>{children}</div>, container)
}

function LayerBookmarks() {
  const { front, bounds, motion } = useResourceBrowser()
  const [open, setOpen] = useState(false)
  const [pendingFrom, setPendingFrom] = useState<ResourceLayer | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hoverSwitched = useRef(false)
  const cancel = () => { clearTimeout(timer.current); timer.current = undefined }
  useEffect(() => cancel, [])
  useEffect(() => {
    if (pendingFrom === null || pendingFrom === front || motion) return
    // Start the brief hold only after the actual exchange has finished.
    const hide = setTimeout(() => setPendingFrom(null), LAYER_BOOKMARK_HIDE_DELAY)
    return () => clearTimeout(hide)
  }, [front, motion, pendingFrom])
  if (!bounds) return null
  const exchanging = Boolean(motion) || pendingFrom !== null
  const expanded = open || exchanging
  const layers: ResourceLayer[] = front === "browser" ? ["browser", "resources"] : ["resources", "browser"]
  const choose = (layer: ResourceLayer) => { cancel(); if (exchanging) return; hoverSwitched.current = true; setPendingFrom(layer !== front ? front : null); setOpen(false); showResourceLayer(layer) }
  const hover = (layer: ResourceLayer) => { cancel(); if (layer !== front && !hoverSwitched.current && !exchanging) timer.current = setTimeout(() => choose(layer), LAYER_HOVER_DELAY) }
  const reopen = () => {
    // Re-entering the handle starts a new hover session even if the surrounding
    // edge never received mouseleave (for example when crossing a native guest).
    if (exchanging) return
    cancel()
    hoverSwitched.current = false
    setOpen(true)
  }
  return createPortal(<div className="resource-layer-edge" style={{ left: bounds.left + bounds.width - 16, top: bounds.top + bounds.height * .42 }}
    onMouseEnter={() => { if (!hoverSwitched.current && !exchanging) setOpen(true) }} onMouseLeave={() => { cancel(); hoverSwitched.current = false; setOpen(false) }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { cancel(); setOpen(false) } }}>
    <button type="button" className="resource-layer-handle" aria-label="切换项目与浏览器图层" aria-expanded={expanded} onMouseEnter={() => { reopen(); hover(front === "browser" ? "resources" : "browser") }} onMouseLeave={cancel} onFocus={reopen} onClick={() => choose(front === "browser" ? "resources" : "browser")}><Layers /></button>
    {expanded && <div className="resource-layer-bookmarks" role="group" aria-label="内容图层（从上到下）" data-resource-layer-popup>
      <div className="resource-layer-bookmarks-heading">内容图层</div>
      {layers.map((layer, index) => <button key={layer} type="button" className="resource-layer-bookmark" data-front={index === 0} aria-pressed={index === 0}
        aria-label={`${layer === "browser" ? "浏览器" : "项目资源库"}，${index === 0 ? "当前" : "悬停切换"}`}
        data-resource-bookmark-motion={motion ? motion.from === layer ? "outgoing" : "incoming" : undefined}
        style={{ top: 26 + index * 36, zIndex: (motion && !motion.raised ? motion.from === layer : front === layer) ? 2 : 1, "--resource-layer-duration": `${LAYER_MOTION_DURATION}ms` } as CSSProperties}
        // A hover session performs one swap. Pointer jitter and the reordered
        // bookmark under the cursor cannot rearm it; leaving the palette does.
        onMouseEnter={() => hover(layer)}
        onMouseLeave={cancel} onFocus={() => { cancel() }} onClick={() => choose(layer)}>
        <span className="resource-layer-bookmark-icon" data-layer={layer}>{layer === "browser" ? <Globe /> : <FolderOpen />}</span>
        <span className="resource-layer-bookmark-label">{layer === "browser" ? "浏览器" : "项目资源库"}</span>
        {index === 0 && <Check className="resource-layer-bookmark-check" />}
      </button>)}
      <button type="button" className="resource-layer-remove" aria-label="移出浏览器图层" title="移出浏览器图层" onClick={() => { cancel(); detachResourceBrowser() }}><X /></button>
    </div>}
  </div>, document.body)
}
