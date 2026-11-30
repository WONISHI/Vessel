/** Runs in the guest so the video retains its authenticated, blob or streaming source. */
export function floatingVideoGuest(command: "list" | "open" | "close" | "bounds", id?: number, assets?: { css: string; sprite: string }) {
  const popupId = "vessel-floating-video"
  const existing = document.getElementById(popupId)
  if (command === "bounds") {
    if (!existing) return null
    const { top, right, bottom, left } = existing.getBoundingClientRect()
    return { top, right, bottom, left, width: innerWidth, height: innerHeight }
  }
  const guest = window as Window & {
    __vesselVideoIds?: { ids: WeakMap<HTMLVideoElement, number>; next: number }
  }
  const registry = guest.__vesselVideoIds ??= { ids: new WeakMap(), next: 1 }
  const videos = Array.from(document.querySelectorAll("video"))
  const floating = existing?.shadowRoot?.querySelector("video")
  if (floating) videos.unshift(floating)
  const hasSource = (video: HTMLVideoElement) =>
    Boolean(video.currentSrc || video.srcObject || video.getAttribute("src"))
  if (command === "list") {
    return videos.filter(hasSource).map((video) => {
      let id = registry.ids.get(video)
      if (id === undefined) {
        id = registry.next++
        registry.ids.set(video, id)
      }
      return { id, floating: video === floating, duration: Number.isFinite(video.duration) ? video.duration : null, live: video.duration === Infinity, width: video.videoWidth, height: video.videoHeight }
    })
  }
  if (command === "close") {
    existing?.shadowRoot?.querySelector<HTMLButtonElement>("button[data-role=close]")?.click()
    return undefined
  }
  const video = videos.find((candidate) => registry.ids.get(candidate) === id)
  if (!video || !hasSource(video)) throw new Error("视频源已变化")
  if (video === floating) return undefined
  existing?.shadowRoot?.querySelector<HTMLButtonElement>("button[data-role=close]")?.click()

  const moveVideo = (parent: Node, anchor: Node | null) => {
    const container = parent as Node & { moveBefore?: (node: Node, anchor: Node | null) => void }
    if (typeof container.moveBefore === "function") container.moveBefore(video, anchor)
    else parent.insertBefore(video, anchor)
  }
  const parent = video.parentNode
  const next = video.nextSibling
  const style = video.getAttribute("style")
  const controls = video.controls
  const rate = video.playbackRate
  const popup = document.createElement("div")
  popup.id = popupId
  popup.popover = "manual"
  popup.setAttribute("role", "dialog")
  popup.setAttribute("aria-label", "悬浮视频")
  popup.style.cssText = "position:fixed;inset:auto;right:16px;bottom:16px;width:min(420px, calc(100vw - 32px));padding:0;margin:0;border:0;border-radius:12px;background:#16181c;color:#f4f4f5;box-shadow:0 0 0 1px #ffffff24,0 12px 36px #0007;overflow:hidden"
  const shadow = popup.attachShadow({ mode: "open" })
  const theme = new CSSStyleSheet()
  theme.replaceSync(`
    header {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      box-shadow: inset 0 -1px #ffffff14;
      font: 600 13px system-ui, sans-serif;
      cursor: grab;
      touch-action: none;
      user-select: none;
    }
    header:active { cursor: grabbing; }
    footer {
      display: flex;
      justify-content: flex-end;
      background: #16181c;
      box-shadow: inset 0 1px #ffffff14;
    }
    .resize-handle {
      width: 32px;
      height: 14px;
      border: 0;
      border-radius: 4px;
      color: #a1a1aa;
      font-size: 13px;
      cursor: ew-resize;
      touch-action: none;
    }
    header span {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    header select, header button, footer button {
      box-sizing: border-box;
      height: 28px;
      border: 1px solid #ffffff16;
      border-radius: 6px;
      background: #ffffff0d;
      color: inherit;
      color-scheme: dark;
      font: 500 12px system-ui, sans-serif;
      cursor: pointer;
    }
    header select { padding-inline: 7px 3px; font-variant-numeric: tabular-nums; }
    option { background: #24262b; }
    header button, footer button { width: 28px; padding: 0; font-size: 18px; line-height: 1; }
    header select:hover, header button:hover, footer button:hover { background: #ffffff20; }
    header select:focus-visible, header button:focus-visible, footer button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 1px; }
  `)
  shadow.adoptedStyleSheets = [theme]
  const bar = document.createElement("header")
  const title = document.createElement("span")
  const updateTitle = () => {
    const episode = /(^|\.)bilibili\.com$/.test(location.hostname)
      ? document.querySelector(".video-pod__item.active .title, #multi_page .list-box li.on .part")
      : null
    const label = episode?.getAttribute("title")?.trim()
      || episode?.textContent?.trim()
      || navigator.mediaSession?.metadata?.title?.trim()
      || video.title.trim()
      || document.title.trim()
      || "悬浮视频"
    popup.setAttribute("aria-label", label)
    title.textContent = label
    title.title = label
  }
  updateTitle()
  const titleTimer = window.setInterval(updateTitle, 1000)
  const speed = document.createElement("select")
  speed.setAttribute("aria-label", "播放速度")
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6]
  for (const value of speeds) speed.add(new Option(`${value}×`, String(value)))
  speed.value = speed.querySelector(`option[value="${rate}"]`) ? String(rate) : "1"
  speed.onchange = () => { video.playbackRate = Number(speed.value) }
  let plyr: { destroy: (callback?: () => void, soft?: boolean) => void } | undefined
  const dock = () => {
    const position = video.currentTime
    const playing = !video.paused
    video.controls = controls
    if (document.pictureInPictureElement !== video) video.playbackRate = rate
    if (style === null) video.removeAttribute("style")
    else video.setAttribute("style", style)
    if (parent?.isConnected) {
      const anchor = next?.parentNode === parent ? next : null
      moveVideo(parent, anchor)
    } else video.pause()
    if (plyr) {
      // Soft destroy keeps the page's own element (a normal destroy swaps in a clone); it also stops playback, so put the state back.
      const instance = plyr
      plyr = undefined
      try { instance.destroy(undefined, true) } catch { /* The wrapper is already gone. */ }
      video.controls = controls
      try { video.currentTime = position } catch { /* Live streams cannot seek. */ }
      if (playing && parent?.isConnected) void video.play().catch(() => {})
    }
  }
  const close = document.createElement("button")
  close.type = "button"
  close.textContent = "×"
  close.dataset.role = "close"
  close.setAttribute("aria-label", "关闭悬浮视频")
  close.onclick = () => {
    window.clearInterval(titleTimer)
    window.removeEventListener("resize", keepInView)
    dock()
    popup.remove()
  }
  const popout = document.createElement("button")
  popout.type = "button"
  popout.textContent = "↗"
  popout.title = "独立悬浮窗口：可拖到 Vessel 之外，始终置顶"
  popout.setAttribute("aria-label", popout.title)
  if (!document.pictureInPictureEnabled) popout.hidden = true
  popout.onclick = () => {
    // The native window has no speed menu, so map its previous/next track buttons to slower/faster and expose play, pause and seek.
    const steps = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6]
    const shift = (direction: 1 | -1) => {
      const current = steps.findIndex((value) => value >= video.playbackRate - 0.001)
      video.playbackRate = steps[Math.min(steps.length - 1, Math.max(0, (current < 0 ? steps.length - 1 : current) + direction))]
    }
    const handlers: [MediaSessionAction, () => void][] = [
      ["play", () => void video.play()], ["pause", () => video.pause()],
      ["seekbackward", () => { video.currentTime = Math.max(0, video.currentTime - 10) }], ["seekforward", () => { video.currentTime += 10 }],
      ["previoustrack", () => shift(-1)], ["nexttrack", () => shift(1)]
    ]
    for (const [action, handler] of handlers) { try { navigator.mediaSession?.setActionHandler(action, handler) } catch { /* Unsupported action. */ } }
    // Native picture-in-picture is an OS-level always-on-top window that can be dragged anywhere on screen.
    video.disablePictureInPicture = false
    video.removeAttribute("disablepictureinpicture")
    void video.requestPictureInPicture().then(() => {
      // Dock the in-page player back; the video element keeps playing in the native window.
      close.click()
    }).catch(() => {
      popout.title = "当前视频不支持独立悬浮窗口"
      popout.style.opacity = "0.4"
    })
  }
  const shot = document.createElement("button")
  shot.type = "button"
  shot.textContent = "▣"
  shot.title = "截取当前画面"
  shot.setAttribute("aria-label", shot.title)
  shot.onclick = () => {
    try {
      const canvas = document.createElement("canvas")
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext("2d")!.drawImage(video, 0, 0)
      canvas.toBlob((blob) => {
        if (!blob) { shot.title = "当前视频不允许截图"; shot.style.opacity = "0.4"; return }
        const clock = new Date(Math.floor(video.currentTime) * 1000).toISOString().slice(11, 19).replace(/:/g, "-")
        const link = document.createElement("a")
        link.href = URL.createObjectURL(blob)
        link.download = `${(title.textContent || "video").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60)}-${clock}.png`
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 4000)
      }, "image/png")
    } catch {
      shot.title = "受保护的视频画面不能截图"
      shot.style.opacity = "0.4"
    }
  }
  const place = (left: number, top: number) => {
    popup.style.right = "auto"
    popup.style.bottom = "auto"
    popup.style.left = `${Math.max(0, Math.min(innerWidth - popup.offsetWidth, left))}px`
    popup.style.top = `${Math.max(0, Math.min(innerHeight - popup.offsetHeight, top))}px`
  }
  const keepInView = () => {
    const rect = popup.getBoundingClientRect()
    place(rect.left, rect.top)
  }
  const resizeTo = (width: number, left: number, top: number) => {
    const maxWidth = innerWidth
    popup.style.width = `${Math.min(maxWidth, Math.max(240, width))}px`
    place(left, top)
  }
  let drag: { x: number; y: number } | undefined
  bar.onpointerdown = (event) => {
    if (event.button !== 0 || (event.target as Element).closest("button, select")) return
    const rect = popup.getBoundingClientRect()
    drag = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    bar.setPointerCapture(event.pointerId)
  }
  bar.onpointermove = (event) => {
    if (!drag) return
    place(event.clientX - drag.x, event.clientY - drag.y)
  }
  bar.onlostpointercapture = () => { drag = undefined }
  bar.append(title, speed, shot, popout, close)
  shadow.append(bar)
  document.documentElement.append(popup)
  popup.showPopover()
  video.controls = true
  video.style.cssText = "display:block;width:100%;height:auto;max-height:65vh;background:black;object-fit:contain"
  const surface = document.createElement("div")
  popup.style.maxWidth = "100vw"
  const footer = document.createElement("footer")
  const resize = document.createElement("button")
  resize.type = "button"
  resize.className = "resize-handle"
  resize.textContent = "↔"
  resize.title = "拖动调整宽度，也可使用左右方向键"
  resize.setAttribute("aria-label", resize.title)
  let sizing: { pointer: number; x: number; rect: DOMRect } | undefined
  resize.onpointerdown = (event) => {
    if (event.button !== 0) return
    sizing = { pointer: event.pointerId, x: event.clientX, rect: popup.getBoundingClientRect() }
    resize.setPointerCapture(event.pointerId)
  }
  resize.onpointermove = (event) => {
    if (sizing?.pointer !== event.pointerId) return
    const { x, rect } = sizing
    resizeTo(rect.width + event.clientX - x, rect.left, rect.top)
  }
  resize.onlostpointercapture = () => { sizing = undefined }
  resize.onkeydown = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    const rect = popup.getBoundingClientRect()
    resizeTo(rect.width + (event.key === "ArrowRight" ? 24 : -24), rect.left, rect.top)
  }
  footer.append(resize)
  shadow.append(surface, footer)
  window.addEventListener("resize", keepInView)
  moveVideo(surface, null)
  const PlyrConstructor = (window as unknown as { Plyr?: new (element: HTMLVideoElement, options: object) => typeof plyr }).Plyr
  if (PlyrConstructor && assets) {
    try {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(`${assets.css}
        .plyr { --plyr-color-main: #22c55e; --plyr-video-background: #000; border-radius: 0; }
        .plyr--video { max-height: 70vh; }
        .plyr__menu__container { z-index: 5; }`)
      shadow.adoptedStyleSheets = [theme, sheet]
      const sprite = document.createElement("div")
      sprite.hidden = true
      sprite.innerHTML = assets.sprite
      shadow.append(sprite)
      plyr = new PlyrConstructor(video, {
        controls: ["play-large", "rewind", "play", "fast-forward", "progress", "current-time", "duration", "mute", "volume", "settings", "pip", "fullscreen"],
        settings: ["speed"],
        speed: { selected: speeds.includes(rate) ? rate : 1, options: speeds },
        loadSprite: false,
        iconUrl: "",
        seekTime: 10,
        keyboard: { focused: true, global: false },
        tooltips: { controls: true, seek: true },
        clickToPlay: true,
        hideControls: true,
        i18n: { play: "播放", pause: "暂停", rewind: "后退 {seektime} 秒", fastForward: "快进 {seektime} 秒", speed: "倍速", normal: "正常", settings: "设置", mute: "静音", unmute: "取消静音", enterFullscreen: "全屏", exitFullscreen: "退出全屏", pip: "画中画", volume: "音量", currentTime: "当前时间", duration: "时长", seek: "拖动进度" }
      })
      speed.hidden = true
    } catch {
      plyr = undefined
      video.controls = true
    }
  }
  void video.play().catch(() => {})
  return undefined
}
