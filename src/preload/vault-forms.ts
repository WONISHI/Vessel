import { vaultCredentialOrigin } from "../shared/vault-origin"
import { SITE_ACCENT_FOREGROUND } from "../shared/browser-accent"
import { ipcRenderer } from "electron"

/** Only top-level HTTP(S) login forms participate; no page-world credential API is exposed. */
export function bindVaultForms(allowSave = true) {
  if (window.top !== window || !vaultCredentialOrigin(location.href)) return
  const visible = (input: HTMLInputElement) => !input.disabled && input.getClientRects().length > 0 && getComputedStyle(input).visibility !== "hidden"
  const fields = (scope: ParentNode) => {
    const inputs = [...scope.querySelectorAll<HTMLInputElement>("input")].filter(visible)
    const hint = (input: HTMLInputElement) => [input.name, input.id, input.placeholder, input.getAttribute("aria-label")].filter(Boolean).join(" ")
    const passwords = inputs.filter(input => input.type === "password" || (["text", "email"].includes(input.type) && (input.autocomplete === "current-password" || /password|passwd|(?:^|[\s_-])pwd(?:$|[\s_-])|密码/i.test(hint(input)))))
    if (passwords.length !== 1 || passwords[0].autocomplete === "new-password") return
    const password = passwords[0]
    // UI selects often contain a visible text input before the actual username.
    const candidates = inputs.filter(input => input !== password && ["text", "email", "tel"].includes(input.type) && !input.closest('[role="combobox"], .el-select, .ant-select, .v-select') && input.getAttribute("aria-autocomplete") !== "list")
    const username = candidates.find(input => input.autocomplete === "username")
      || candidates.find(input => /username|user[_-]?name|account|login|email|phone|mobile|账号|帐号|用户名|手机号|邮箱/i.test(hint(input)))
      || candidates.find(input => input.type === "email")
      || candidates.find(input => !input.readOnly)
      || candidates[0]
    return username ? { username, password } : undefined
  }
  const reported = new WeakMap<HTMLFormElement, string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const capture = (form: HTMLFormElement) => {
    if (!allowSave || !form.isConnected || new URL(form.action || location.href, location.href).origin !== location.origin) return
    const pair = fields(form)
    if (!pair) return
    const { username, password } = pair
    if (!username?.value || !password.value) return
    const identity = JSON.stringify([username.value, password.value])
    if (reported.get(form) === identity) return
    reported.set(form, identity)
    setTimeout(() => reported.delete(form), 60000)
    ipcRenderer.send("vault:submit", { username: username.value, password: password.value })
  }
  window.addEventListener("submit", (event) => {
    if (event.isTrusted && event.target instanceof HTMLFormElement) { clearTimeout(timer); capture(event.target) }
  }, true)
  window.addEventListener("focusout", (event) => {
    const field = event.target
    if (!event.isTrusted || !(field instanceof HTMLInputElement) || !field.form) return
    if (!["text", "email", "password"].includes(field.type)) return
    const form = field.form
    clearTimeout(timer)
    timer = setTimeout(() => {
      // Wait until the user leaves the credential fields; never interrupt typing.
      const focused = document.activeElement
      if (focused instanceof HTMLInputElement && focused.form === form && ["text", "email", "password"].includes(focused.type)) return
      capture(form)
    }, 500)
  }, true)
  // Chrome-style suggestions: focusing the account or password field lists saved accounts for this origin.
  type Suggestion = { id: string; username: string }
  let menu: HTMLDivElement | undefined, menuInput: HTMLInputElement | undefined, suggestions: Suggestion[] = []
  let cached: { items: Suggestion[]; expires: number } | undefined
  let pending: Promise<Suggestion[]> | undefined
  let cacheRevision = 0, menuRevision = 0
  const loadSuggestions = () => {
    if (cached && cached.expires > Date.now()) return Promise.resolve(cached.items)
    if (pending) return pending
    const revision = cacheRevision
    const request = Promise.resolve().then(() => ipcRenderer.invoke('vault:suggest')).then((value: unknown) => {
      if (revision !== cacheRevision) return []
      const items = Array.isArray(value) ? value.filter((item): item is Suggestion => item && typeof item.id === 'string' && typeof item.username === 'string') : []
      cached = { items, expires: Date.now() + 15000 }
      return items
    }).catch(() => []).finally(() => { if (pending === request) pending = undefined })
    pending = request
    return request
  }
  const loginFields = (input: HTMLInputElement) => {
    const pair = fields(input.form ?? document)
    return pair && (input === pair.password || input === pair.username)
  }

  let siteColor = "#16a34a"
  const applySiteColor = (host: HTMLElement) => {
    host.style.setProperty("--vessel-site-color", siteColor)
    host.style.setProperty("--vessel-site-foreground", SITE_ACCENT_FOREGROUND)
  }
  ipcRenderer.on("vessel:site-color", (_event, color: unknown) => {
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return
    siteColor = color
    if (menu) applySiteColor(menu)
  })
  const closeMenu = () => { menuRevision++; menu?.remove(); menu = undefined; menuInput = undefined }
  ipcRenderer.on('vault:suggestions-changed', () => {
    cacheRevision++; cached = undefined; pending = undefined; closeMenu()
    void loadSuggestions()
  })
  const place = () => {
    if (!menu || !menuInput?.isConnected) return closeMenu()
    const rect = menuInput.getBoundingClientRect()
    Object.assign(menu.style, { left: `${rect.left}px`, top: `${rect.bottom + 2}px`, width: `${Math.max(200, rect.width)}px` })
  }
  const open = async (input: HTMLInputElement) => {
    if (!loginFields(input)) return
    if (menuInput !== input) closeMenu()
    menuInput = input
    const revision = ++menuRevision
    const list = cached && cached.expires > Date.now() ? cached.items : await loadSuggestions()
    if (revision !== menuRevision || document.activeElement !== input || !input.isConnected) return
    if (!list.length) { closeMenu(); return }
    suggestions = list
    closeMenu()
    menuInput = input
    const host = document.createElement("div")
    host.style.cssText = "position:fixed;z-index:2147483647;"
    applySiteColor(host)
    const shadow = host.attachShadow({ mode: "closed" })
    const style = document.createElement("style")
    style.textContent = ".box{box-sizing:border-box;padding:4px;background:#fff;color:#1c1917;border:1px solid #e7e5e4;border-radius:10px;box-shadow:0 8px 28px #0000002b;font:13px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;max-height:240px;overflow:auto}.hint{padding:4px 8px 6px;font-size:11px;color:#78716c}button{display:flex;width:100%;align-items:center;gap:8px;padding:7px 8px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}button:hover,button:focus-visible{background:var(--vessel-site-color,#16a34a);color:var(--vessel-site-foreground,#fff);outline:none}svg{flex:none;width:14px;height:14px}@media (prefers-color-scheme:dark){.box{background:#23272d;color:#f1f5f9;border-color:#363c44}.hint{color:#9ca3af}}"
    const box = document.createElement("div")
    box.className = "box"
    const hint = document.createElement("div")
    hint.className = "hint"
    hint.textContent = "选择已保存的账号"
    box.append(hint)
    const typed = input.type === "password" ? "" : input.value.trim().toLowerCase()
    for (const item of suggestions.filter((entry) => !typed || entry.username.toLowerCase().includes(typed))) {
      const button = document.createElement("button")
      button.type = "button"
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m10.85 12.15 8.4-8.4M18 5l3 3M15 8l2 2"/></svg>'
      const label = document.createElement("span")
      label.textContent = item.username || "未提供账号"
      button.append(label)
      // Keep focus in the page field and require a real click so pages cannot trigger a fill.
      button.addEventListener("mousedown", (event) => event.preventDefault())
      button.addEventListener("click", (event) => {
        if (!event.isTrusted) return
        ipcRenderer.send("vault:use", item.id)
        closeMenu()
      })
      box.append(button)
    }
    if (box.childElementCount === 1) return
    shadow.append(style, box)
    document.documentElement.append(host)
    menu = host
    place()
  }
  window.addEventListener("focusin", (event) => {
    if (event.isTrusted && event.target instanceof HTMLInputElement) void open(event.target)
  }, true)
  window.addEventListener("input", (event) => {
    if (event.isTrusted && event.target instanceof HTMLInputElement) void open(event.target)
  }, true)
  // Start the potentially remote read before the first click, then filter locally while typing.
  const prefetch = () => { void loadSuggestions() }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prefetch, { once: true })
  else prefetch()
  window.addEventListener('pointerover', (event) => {
    if (event.isTrusted && event.target instanceof HTMLInputElement && loginFields(event.target)) void loadSuggestions()
  }, true)
  window.addEventListener('click', (event) => {
    if (event.isTrusted && event.target instanceof HTMLInputElement) void open(event.target)
  }, true)
  window.addEventListener("focusout", () => setTimeout(() => { if (document.activeElement !== menuInput) closeMenu() }, 150), true)
  window.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu() }, true)
  window.addEventListener("scroll", closeMenu, true)
  window.addEventListener("resize", closeMenu)
  ipcRenderer.on("vault:fill", (_event, data: { origin: string; username: string; password: string }) => {
    if (location.origin !== data.origin) return
    const pair = fields(document)
    if (!pair) return
    const { username, password } = pair, form = password.form
    if (!form || new URL(form.action || location.href, location.href).origin !== location.origin) return
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
    for (const [input, value] of [[username, data.username], [password, data.password]] as const) {
      if (!input) continue
      setter.call(input, value)
      input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true }))
    }
  })
}
