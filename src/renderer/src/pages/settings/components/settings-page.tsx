import { DatabaseSyncSettings } from "./database-sync-settings"
import { TypographySettings } from "./typography-settings"
import { FileTypeBadgeSettings } from "./file-type-badge-settings"
import { DirectoryTreeSettingsPanel } from "./directory-tree-settings"
import { FileIconSettings } from "./file-icon-settings"
import { GitDecorationSettings } from "./git-decoration-settings"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { AppUpdateSettings } from "./app-update-settings"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { AttachmentLibrarySettings } from "@/pages/settings/components/attachment-library-settings"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { applyAppearance } from "@/pages/settings/appearance"
import { sections } from "@/pages/settings/components/index-shared"
import { Row } from "@/pages/settings/components/row"
import { ShortcutSettings } from "@/pages/settings/components/shortcuts"
import { SyncDiagnosticsPanel } from "@/pages/settings/components/sync-diagnostics"
import { useRouter } from "@vessel/react-router"
import type { AppSettings, BackupStatus } from "@vessel/type"
import type { DatabaseSyncStatus } from "@vessel/type/database-sync"
import { defaultEditorFontSize, defaultSettings, isLegacyDefaultIgnoredFiles } from "@vessel/utils"
import { ArrowLeft, ChevronDown, CheckCircle2, Clock, Cloud, Download, LogIn, LogOut, RefreshCw, RotateCcw, Save, Settings, Upload } from "lucide-react"
import { version as reactVersion, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

type SettingsPageSnapshot = {
  settings: AppSettings
  info: Awaited<ReturnType<Window["electronAPI"]["getSettingsInfo"]>>
  status: BackupStatus
}
// Cache committed data only; unsaved edits and secrets never survive a visit.
let settingsPageSnapshot: SettingsPageSnapshot | undefined

const configFormat = "vessel-settings"
const configVersion = 1

const { backup: backupDefaults, ...settingsDefaults } = defaultSettings
const { hasSecret: _hasSecret, ...backupConfigDefaults } = backupDefaults

function readConfigFields(input: Record<string, unknown>, defaults: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(defaults).filter(([key]) => Object.hasOwn(input, key)).map(([key, fallback]) => {
    const value = input[key]
    const valid = Array.isArray(fallback)
      ? Array.isArray(value) && value.every((entry) => typeof entry === "string")
      : typeof value === typeof fallback
    if (!valid) throw new Error(`配置项 ${key} 的格式无效`)
    return [key, value]
  }))
}

function parseSettingsConfig(text: string) {
  let document: { format?: unknown; version?: unknown; settings?: unknown } | null
  try {
    document = JSON.parse(text)
  } catch {
    throw new Error("配置文件不是有效的 JSON")
  }
  if (document?.format !== configFormat || document.version !== configVersion ||
      !document.settings || typeof document.settings !== "object" || Array.isArray(document.settings)) {
    throw new Error("无法识别此 Vessel 配置文件或版本")
  }
  const input = document.settings as Record<string, unknown>
  const settings = readConfigFields(input, settingsDefaults)
  const backup = input.backup
  if (backup !== undefined && (!backup || typeof backup !== "object" || Array.isArray(backup))) {
    throw new Error("同步与备份配置的格式无效")
  }
  const fields = backup as Record<string, unknown> | undefined
  const backupConfig = fields ? readConfigFields(fields, backupConfigDefaults) : {}
  const secretKey = fields?.secretKey
  if (secretKey !== undefined && (typeof secretKey !== "string" || secretKey.length > 4096)) {
    throw new Error("Secret Key 格式无效")
  }
  if (!Object.keys(settings).length && !Object.keys(backupConfig).length && secretKey === undefined) {
    throw new Error("配置文件没有可导入的设置")
  }
  return { settings, backupConfig, secretKey }
}

/** Renders the settings page component. */
export function SettingsPage() {
  const router = useRouter()
  const [error, setError] = useState("")
  const [account, setAccount] = useState<DatabaseSyncStatus>()
  const [accountBusy, setAccountBusy] = useState(false)
  const [logoutStep, setLogoutStep] = useState<0 | 1 | 2>(0)
  const [logoutError, setLogoutError] = useState('')
  useEffect(() => {
    let alive = true
    const api = window.electronAPI.databaseSync
    if (api) void api.status().then(value => { if (alive) setAccount(value) }).catch(() => { if (alive) setError('无法读取登录状态，请重试') })
    return () => { alive = false }
  }, [])
  const openAccountLogin = async () => {
    if (accountBusy) return
    setAccountBusy(true)
    setLogoutError('')
    try {
      if (account?.user) await window.electronAPI.databaseSync.logout()
      setLogoutStep(0)
      await router.push('/login')
    } catch (error) {
      const message = error instanceof Error ? error.message : '退出登录失败，请重试'
      if (account?.user) setLogoutError(message)
      setError(message)
    } finally { setAccountBusy(false) }
  }
  const [syncExpanded, setSyncExpanded] = useState(false)
  const configInput = useRef<HTMLInputElement>(null)
  const [section, setSection] = useState<(typeof sections)[number]["id"]>("about")
  const [draft, setDraft] = useState<AppSettings>(() => structuredClone(settingsPageSnapshot?.settings ?? defaultSettings))
  const [saved, setSaved] = useState<AppSettings | undefined>(() => settingsPageSnapshot?.settings)
  const [secret, setSecret] = useState<string | undefined>()
  const [confirmExport, setConfirmExport] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<BackupStatus>(() => settingsPageSnapshot?.status ?? { running: false })
  const [preview, setPreview] = useState<BackupStatus>()
  const [previewLimit, setPreviewLimit] = useState(100)
  const [info, setInfo] = useState(() => settingsPageSnapshot?.info ?? { version: "…", electron: "…", node: "…", deviceName: "正在读取设备信息…" })
  useEffect(() => {
    if (saved) settingsPageSnapshot = { settings: saved, info, status }
  }, [saved, info, status])
  useEffect(() => {
    let alive = true
    let revision = 0
    /** Refreshes refresh. */
    const refresh = () => {
      const request = ++revision
      void Promise.all([window.electronAPI.getSettings(), window.electronAPI.getSettingsInfo(), window.electronAPI.getBackupStatus()])
        .then(([value, version, backup]) => {
          if (!alive || request !== revision) return
          const normalized: AppSettings = isLegacyDefaultIgnoredFiles(value.ignoredFiles)
            ? { ...value, ignoredFiles: defaultSettings.ignoredFiles }
            : value
          setDraft(normalized)
          setSaved(normalized)
          setSecret(undefined)
          setInfo({ ...version, deviceName: version.deviceName || "设备信息暂不可用" })
          setStatus(backup)
        })
        .catch((error) => { if (alive && request === revision) setError(String(error)) })
    }
    refresh()
    window.addEventListener("vessel:sync-context", refresh)
    return () => { alive = false; window.removeEventListener("vessel:sync-context", refresh) }
  }, [])
  useEffect(() => {
    if (section !== "sync") return
    const timer = setInterval(() => {
      void window.electronAPI
        .getBackupStatus()
        .then(setStatus)
        .catch(() => {})
    }, 3000)
    return () => clearInterval(timer)
  }, [section])
  const dirty = !!saved && (JSON.stringify(saved) !== JSON.stringify(draft) || secret !== undefined)

  /** Refreshes the current state. */
  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const syncAutoSaveKeys = new Set<keyof AppSettings["backup"]>(["enabled", "automatic", "minutes", "syncOnSave", "direction", "concurrency", "conflictStrategy", "propagateDeletes", "deleteThresholdPercent", "maxFileSizeMB", "logEnabled"])

  /** Backs up backup. */
  const backup = <K extends keyof AppSettings["backup"]>(key: K, value: AppSettings["backup"][K]) => {
    setPreview(undefined)
    const nextDraft: AppSettings = { ...draft, backup: { ...draft.backup, [key]: value } }
    setDraft(nextDraft)
    if (syncAutoSaveKeys.has(key) && (secret || nextDraft.backup.hasSecret) && nextDraft.backup.endpoint && nextDraft.backup.bucket && nextDraft.backup.accessKey && nextDraft.backup.workspacePath) {
      void window.electronAPI
        .saveSettings(nextDraft, secret)
        .then((next) => {
          setDraft(next)
          setSaved(next)
          setSecret(undefined)
          window.dispatchEvent(new Event("vessel:settings-saved"))
          toast.success("同步设置已保存")
        })
        .catch((err) => {
          console.error("Auto save backup failed:", err)
        })
    }
  }

  /** Runs run. */
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError("")
    try {
      await action()
    } catch (error) {
      setError(String(error).replace(/^Error: Error invoking remote method '[^']+': (?:Error: )?/, ""))
    } finally {
      setBusy(false)
    }
  }

  const exportConfig = () => void run(async () => {
    if (!saved) return
    const secretKey = saved.backup.hasSecret
      ? await window.electronAPI.getBackupExportSecret(saved.backup.workspacePath)
      : undefined
    const settings = {
      ...readConfigFields({ ...saved }, settingsDefaults),
      backup: { ...readConfigFields(saved.backup, backupConfigDefaults), secretKey }
    }
    const json = JSON.stringify({ format: configFormat, version: configVersion, settings }, null, 2)
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }))
    const link = document.createElement("a")
    link.href = url
    link.download = "vessel-settings.json"
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })

  const importConfig = (file: File) => void run(async () => {
    if (file.size > 4 * 1024 * 1024) throw new Error("配置文件不能超过 4 MB")
    const imported = parseSettingsConfig(await file.text())
    if (dirty && !confirm("导入会覆盖配置文件中对应的未保存设置，是否继续？")) return
    setDraft((current) => ({
      ...current,
      ...imported.settings,
      backup: { ...current.backup, ...imported.backupConfig }
    }))
    if (imported.secretKey !== undefined) setSecret(imported.secretKey)
    setPreview(undefined)
    toast.success("配置已载入，请点击保存应用")
  })

  /** Performs the back operation. */
  const back = () => {
    if (dirty && !confirm("有未保存的设置，确定返回吗？")) return
    // A restored settings page can be the first entry in this window's history.
    const historyIndex: unknown = window.history.state?.idx
    if (typeof historyIndex === "number" && historyIndex > 0) {
      void router.back()
    } else {
      void router.replace("/")
    }
  }
  return (
    <div data-page-transition-loading={!saved && !error ? "" : undefined} className="vessel-settings flex h-dvh w-full flex-col bg-background text-foreground">
      <ConfirmDialog
        key={logoutStep}
        open={logoutStep !== 0}
        onOpenChange={open => { if (!open) { setLogoutStep(0); setLogoutError('') } }}
        title={logoutStep === 2 ? '再次确认退出登录' : '退出登录'}
        description={logoutStep === 2 ? '确认退出当前账号并返回登录页面？' : `是否退出当前账号 ${account?.user?.name ?? ''}？`}
        confirmText={logoutStep === 2 ? '确认退出' : '继续'}
        tone="primary"
        busy={accountBusy}
        error={logoutError}
        onConfirm={() => { if (logoutStep === 1) setLogoutStep(2); else if (logoutStep === 2) void openAccountLogin() }}
      />
      <ConfirmDialog
        open={confirmExport}
        onOpenChange={setConfirmExport}
        title="导出设置"
        description="导出的配置文件包含明文 S3 密钥，请妥善保管。"
        confirmText="继续导出"
        tone="primary"
        onConfirm={() => {
          setConfirmExport(false)
          exportConfig()
        }}
      />
      <header className="tool-page-header">
        <Button
          variant="ghost"
          size="icon"
          className="hover:!bg-[#17A34A] hover:!text-white hover:[&_svg]:!text-white hover:[&_svg]:!stroke-white active:!bg-green-700 active:!text-white"
          aria-label="返回"
          data-title="返回"
          data-title-side="bottom"
          onClick={back}
        >
          <ArrowLeft className="size-5" />
        </Button>
        <div className="tool-page-brand">
          <Settings className="size-6" />
        </div>
        <div className="tool-page-heading">
          <h1 className="text-xl font-bold">设置</h1>
          <p className="mt-1 text-xs text-muted-foreground">自定义 Vessel 的外观、行为和功能</p>
        </div>
        <div className="tool-page-actions">
          <input ref={configInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ""
            if (file) importConfig(file)
          }} />
          <Button variant="outline" className="hover:!text-white" disabled={!saved || busy} onClick={() => configInput.current?.click()}>
            <Upload className="size-4" />
            导入
          </Button>
          <Button variant="outline" className="hover:!text-white" disabled={!saved || busy} onClick={() => saved?.backup.hasSecret ? setConfirmExport(true) : exportConfig()}>
            <Download className="size-4" />
            导出
          </Button>
          <Button
            variant="outline"
            disabled={!saved || busy}
            className="hover:!bg-[#17A34A] hover:!text-white hover:[&_svg]:!text-white hover:[&_svg]:!stroke-white active:!bg-green-700 active:!text-white"
            onClick={() => {
              setDraft({ ...structuredClone(defaultSettings), backup: { ...defaultSettings.backup, workspacePath: draft.backup.workspacePath } })
              setSecret("")
            }}
          >
            <RotateCcw className="size-4" />
            重置
          </Button>
          <Button
            disabled={!saved || busy || !dirty}
            className="!bg-green-600 !text-white hover:!bg-green-700"
            onClick={() =>
              void run(async () => {
                const next = await window.electronAPI.saveSettings(draft, secret)
                setDraft(next)
                setSaved(next)
                setSecret(undefined)
                applyAppearance(next)
                window.dispatchEvent(new Event("vessel:settings-saved"))
                toast.success("设置已保存")
              })
            }
          >
            <Save className="size-4" />
            保存
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="设置分类"
          className="w-48 shrink-0 border-r bg-card p-3 max-sm:w-32"
        >
          {sections.filter(entry => entry.id !== 'database-sync').map(({ id, label, icon: Icon }) => id === 'sync' ? (
            <div key="sync">
              <button type="button" aria-expanded={syncExpanded} onClick={() => setSyncExpanded(value => !value)} className="mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm text-muted-foreground hover:bg-muted"><RefreshCw className="size-4 shrink-0" />同步<ChevronDown className={`ml-auto size-3 transition-transform ${syncExpanded ? 'rotate-180' : '-rotate-90'}`} /></button>
              {syncExpanded && <div className="mb-2 ml-5 border-l pl-2">{sections.filter(entry => entry.id === 'sync' || entry.id === 'database-sync').map(entry => <button type="button" key={entry.id} aria-current={section === entry.id ? 'page' : undefined} onClick={() => setSection(entry.id)} className={`mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs ${section === entry.id ? 'bg-green-50 font-semibold text-green-600 dark:bg-[#3a4048] dark:text-[#e6e8eb]' : 'text-muted-foreground hover:bg-muted'}`}><entry.icon className="size-3.5 shrink-0" />{entry.label}</button>)}</div>}
            </div>
          ) : (
            <button key={id} aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)} className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm ${section === id ? 'bg-green-50 font-semibold text-green-600 dark:bg-[#3a4048] dark:text-[#e6e8eb]' : 'text-muted-foreground hover:bg-muted'}`}><Icon className="size-4 shrink-0" />{label}</button>
          ))}
        </nav>
        <ScrollArea className="min-h-0 min-w-0 flex-1 bg-muted/20 [&_[data-radix-scroll-area-viewport]>div]:!block">
          <main className="p-6">
            <div className="mx-auto max-w-[860px]">
              {error && (
                <p
                  role="alert"
                  className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600"
                >
                  {error}
                </p>
              )}
              {!saved && !error && <p role="status">正在读取设置…</p>}
              {section === "about" && (
                <>
                  <h2>关于 Vessel</h2>
                  <p className="settings-description">应用信息、个人资料和版本详情</p>
                  <AppUpdateSettings />
                  <div className="settings-card mb-4 flex items-center justify-between gap-4 p-4 text-sm">
                    <div><p className="font-medium">剪贴板界面 · EcoPaste</p><p className="mt-1 text-xs text-muted-foreground">基于 EcoPaste 适配，使用 Apache-2.0 许可证，历史记录仅保存在本机。</p></div>
                    <Button variant="outline" size="sm" onClick={() => void window.electronAPI.openExternal("https://github.com/EcoPasteHub/EcoPaste")}>开源项目</Button>
                  </div>
                  <div className="settings-card mb-4 flex items-center justify-between gap-4 p-4 text-sm">
                    <div><p className="font-medium">截图编辑器 · eSearch</p><p className="mt-1 text-xs text-muted-foreground">完整移植 eSearch 截图模块，在 Vessel 内运行，遵循 GPL-3.0 许可证。</p></div>
                    <div className="flex shrink-0 gap-2">
                      <Button variant="outline" size="sm" onClick={() => void window.electronAPI.openScreenshotSettings()}>截图设置</Button>
                      <Button variant="outline" size="sm" onClick={() => void window.electronAPI.openExternal("https://github.com/xushengfeng/eSearch")}>开源项目</Button>
                    </div>
                  </div>
                  <div className="settings-card flex items-center gap-4 p-6">
                      <span className="flex size-16 items-center justify-center overflow-hidden rounded-2xl bg-green-100 text-2xl font-bold text-green-700">
                        {draft.avatar ? (
                          <img
                            src={draft.avatar}
                            alt="头像"
                            className="size-full object-cover"
                          />
                        ) : (
                          (account?.user?.name ?? info.deviceName).slice(0, 1)
                        )}
                      </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="break-all text-lg font-semibold">{account?.user?.name ?? info.deviceName}</h3>
                      <span className="mt-2 inline-block rounded bg-green-50 px-2 py-1 text-xs text-green-700">{account?.user ? (account.domain === 'user' ? '用户域账号' : '系统域账号') : '本地用户'}</span>
                    </div>
                    <div className="ml-auto flex shrink-0 flex-col items-end gap-2">
                      <Button variant="outline" size="sm" disabled={accountBusy || (!!window.electronAPI.databaseSync && !account)} onClick={() => { if (account?.user) { setLogoutError(''); setLogoutStep(1) } else void openAccountLogin() }}>
                        {account?.user ? <LogOut className="size-4" /> : <LogIn className="size-4" />}
                        {account?.user ? '退出登录' : '登录'}
                      </Button>
                      <span className="text-xs text-muted-foreground">v{info.version}</span>
                    </div>
                  </div>
                  <div className="settings-card">
                    <Row title="用户名" description={account?.user ? '当前登录域的账号' : '电脑型号与 MAC 物理地址'}>
                      <span className="break-all text-right text-sm text-stone-700 dark:text-stone-300" aria-label="用户名">{account?.user?.name ?? info.deviceName}</span>
                    </Row>
                  </div>
                  <div className="settings-card">
                    <Row
                      title="当前版本"
                      description={`Vessel v${info.version}`}
                    />
                    <Row
                      title="Electron"
                      description={info.electron}
                    />
                    <Row
                      title="React"
                      description={reactVersion}
                    />
                    <Row
                      title="Node.js"
                      description={info.node}
                    />
                  </div>
                </>
              )}
              {section === "appearance" && (
                <>
                  <h2>外观设置</h2>
                  <p className="settings-description">自定义应用的主题、字体和显示大小</p>
                  <div className="settings-card-group">
                  <div className="settings-card">
                    <Row
                      title="主题模式"
                      description="选择应用的明暗主题"
                    >
                      <Select
                        value={draft.theme}
                        onValueChange={(value) => update("theme", value as AppSettings["theme"])}
                      >
                        <SelectTrigger
                          aria-label="主题模式"
                          className="w-[200px]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="settings-select-popup">
                          <SelectItem value="light">浅色</SelectItem>
                          <SelectItem value="dark">深色</SelectItem>
                          <SelectItem value="system">跟随系统</SelectItem>
                        </SelectContent>
                      </Select>
                    </Row>
                  </div>
                  <TypographySettings value={draft} onChange={(patch) => setDraft(current => ({ ...current, ...patch }))} />
                  <FileIconSettings value={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
                  <FileTypeBadgeSettings value={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
                  <GitDecorationSettings value={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
                  <DirectoryTreeSettingsPanel value={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
                  </div>
                  <div className="settings-card p-5">
                    <h3>界面字体预览</h3>
                    <div
                      className="mt-3 rounded-lg bg-muted p-4"
                      style={{ fontFamily: `${draft.font}, sans-serif`, fontSize: draft.fontSize }}
                    >
                      <strong>Vessel 笔记应用</strong>
                      <p className="mt-2">The quick brown fox jumps over the lazy dog. 本地优先的 Markdown 编辑器。</p>
                    </div>
                    <h3 className="mt-5">编辑器字体预览</h3>
                    <pre className="mt-3 overflow-x-auto rounded-lg bg-muted p-4" style={{ fontFamily: `"${draft.editorFont ?? "Menlo"}", monospace`, fontSize: draft.editorFontSize ?? defaultEditorFontSize }}>
                      {"const message = \"Hello, Vessel\";\n// 独立设置代码编辑器的字体与字号"}
                    </pre>
                  </div>
                </>
              )}
              {section === "shortcuts" && <ShortcutSettings />}
              {section === "general" && (
                <>
                  <h2>通用配置</h2>
                  <p className="settings-description">应用通用选项与页面行为</p>
                  <div className="settings-card">
                    <Row title="浏览器搜索引擎">
                      <Select
                        value={draft.searchEngine || "bing"}
                        onValueChange={(value) => update("searchEngine", value as AppSettings["searchEngine"])}
                      >
                        <SelectTrigger aria-label="浏览器搜索引擎">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="settings-select-popup">
                          {[
                            ["bing", "Bing"],
                            ["google", "Google"],
                            ["baidu", "百度"],
                            ["duckduckgo", "DuckDuckGo"]
                          ].map(([value, label]) => (
                            <SelectItem
                              key={value}
                              value={value}
                            >
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Row>
                    <Row title="浏览器默认缩放" description="新标签页打开的网页和搜索结果使用此比例，普通与无痕模式均生效。100% 为原始大小。">
                      <Select value={String(draft.browserDefaultZoom ?? 1)} onValueChange={value => { if (value) update("browserDefaultZoom", Number(value)) }}>
                        <SelectTrigger aria-label="浏览器默认缩放"><SelectValue /></SelectTrigger>
                        <SelectContent className="settings-select-popup">
                          {[0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map(value => <SelectItem key={value} value={String(value)}>{Math.round(value * 100)}%</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </Row>
                    <Row title="项目资源库粘性滚动" description="滚动文件列表时，在顶部固定当前目录的父级路径，方便定位和展开收起。仅作用于项目资源库。">
                      <Switch aria-label="项目资源库粘性滚动" checked={draft.resourceTreeStickyScroll !== false} onCheckedChange={value => update("resourceTreeStickyScroll", value)} />
                    </Row>
                    <Row title="网页错误提醒" description="监听本地开发网页的控制台错误，并在页面上方显示错误详情。默认关闭，关闭后清除已有提醒。">
                      <Switch aria-label="网页错误提醒" checked={draft.browserErrorAlertsEnabled === true} onCheckedChange={value => update("browserErrorAlertsEnabled", value)} />
                    </Row>
                    <Row title="同域名标签折叠" description="将同域名网页折叠为一组；所有本地文件统一归入“本地资源”。悬停可查看和切换，固定网页与普通网页分别分组。">
                      <Switch aria-label="同域名标签折叠" checked={draft.browserGroupSameDomain !== false} onCheckedChange={value => update("browserGroupSameDomain", value)} />
                    </Row>
                    <Row title="同域名书签自动分组" description="自动归拢同一域名的未分组书签，手动归组和移出分组的书签保留原位置。关闭后停止自动归组。">
                      <Switch aria-label="同域名书签自动分组" checked={draft.browserGroupBookmarksSameDomain === true} onCheckedChange={value => update("browserGroupBookmarksSameDomain", value)} />
                    </Row>
                    <Row
                      title="开启代理"
                      description="开启后在开发工具中显示代理管理；关闭会断开代理。"
                    >
                      <Switch
                        aria-label="开启代理"
                        checked={!!draft.proxyEnabled}
                        onCheckedChange={(value) => update("proxyEnabled", value)}
                      />
                    </Row>
                    <Row
                      title="独立控制台跟随 Vessel"
                      description="开启后，普通窗口下控制台随 Vessel 移动。独立控制台始终在 Vessel 前台时悬浮，切换软件后恢复原位置，支持全屏。"
                    >
                      <Switch
                        aria-label="独立控制台跟随 Vessel"
                        checked={draft.browserDevtoolsFollowWindow === true}
                        onCheckedChange={(value) => update("browserDevtoolsFollowWindow", value)}
                      />
                    </Row>
                    <Row
                      title="端外截图"
                      description="Mac 使用 Control+X，Windows 使用 F1 在其他应用中截图。"
                    >
                      <Switch
                        aria-label="端外截图"
                        checked={draft.externalScreenshot !== false}
                        onCheckedChange={(value) => update("externalScreenshot", value)}
                      />
                    </Row>
                    <Row
                      title="端外文件预览"
                      description="允许通过系统“打开方式”使用 Vessel 预览文件。"
                    >
                      <Switch
                        aria-label="端外文件预览"
                        checked={draft.externalPreview !== false}
                        onCheckedChange={(value) => update("externalPreview", value)}
                      />
                    </Row>
                    <Row title="悬浮视频窗口" description="在内置浏览器检测网页视频，并在可拖动的窗口中播放。">
                      <Switch aria-label="悬浮视频窗口" checked={draft.floatingVideoEnabled === true} onCheckedChange={(value) => update("floatingVideoEnabled", value)} />
                    </Row>
                    <Collapsible>
                      <div className="settings-row">
                        <CollapsibleTrigger className="settings-attachment-trigger group min-w-0 flex-1 rounded text-left">
                          <span className="flex items-center gap-2 text-sm font-semibold">
                            <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=closed]:-rotate-90" />
                            监听页面跳转
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">开启后，非链接跳转时在右上角选择打开方式，超时按原方式跳转。</span>
                        </CollapsibleTrigger>
                        <Switch aria-label="监听页面跳转" checked={!!draft.monitorNavigation} onCheckedChange={(value) => update("monitorNavigation", value)} />
                      </div>
                      <CollapsibleContent className="px-5 pb-4">
                        <Row title="默认跳转等待时间" description="单位为毫秒，默认 3000；设为 0 时立即按原方式跳转。">
                          <Input
                            type="number"
                            aria-label="默认跳转等待时间（毫秒）"
                            min={0}
                            max={2147483647}
                            step={1}
                            className="w-40"
                            value={draft.navigationDelayMs ?? 3000}
                            onChange={(event) => {
                              const value = event.target.valueAsNumber
                              if (Number.isInteger(value) && value >= 0 && value <= 2147483647) update("navigationDelayMs", value)
                            }}
                          />
                        </Row>
                      </CollapsibleContent>
                    </Collapsible>
                    <AttachmentLibrarySettings
                      enabled={draft.attachmentLibraryEnabled === true}
                      folders={draft.attachmentFolders ?? ["~/images", "~/img"]}
                      onEnabledChange={(value) => update("attachmentLibraryEnabled", value)}
                      onFoldersChange={(value) => update("attachmentFolders", value)}
                    />
                    <Row
                      title="活动栏全局搜索"
                      description="开启后在左侧活动栏显示全局搜索入口；关闭后仅保留侧边栏和快捷键搜索。"
                    >
                      <Switch
                        aria-label="活动栏全局搜索"
                        checked={!!draft.globalSearchEnabled}
                        onCheckedChange={(value) => update("globalSearchEnabled", value)}
                      />
                    </Row>
                    <Row
                      title="忽略文件与文件夹"
                      description="配置在工作区和项目资源区中需要过滤隐藏的文件或文件夹名称，多个以逗号分隔。默认：.obsidian, .git, .DS_Store, .vscode, .vessel"
                    >
                      <Input
                        aria-label="忽略文件与文件夹"
                        className="!w-[280px]"
                        value={
                          isLegacyDefaultIgnoredFiles(draft.ignoredFiles)
                            ? ".obsidian, .git, .DS_Store, .vscode, .vessel"
                            : (draft.ignoredFiles ?? ".obsidian, .git, .DS_Store, .vscode, .vessel")
                        }
                        placeholder=".obsidian, .git, .DS_Store, .vscode, .vessel"
                        onChange={(e) => update("ignoredFiles", e.target.value)}
                      />
                    </Row>
                  </div>
                </>
              )}
              {section === "database-sync" && <DatabaseSyncSettings onRequestLogin={() => { void router.push("/login") }} />}
              {section === "sync" && (
                <>
                  <h2>备份与迁移</h2>
                  <p className="settings-description">{draft.backup.workspacePath ? `当前工作区：${draft.backup.workspacePath}。仅同步此目录中的文件。` : "请先进入工作区。项目资源库不支持同步。"}</p>
                  <div className="settings-card p-5">
                    <div className="mb-4 flex gap-3 rounded-xl border border-green-500 bg-green-50 p-4 dark:bg-green-950">
                      <Cloud className="size-8 text-blue-600" />
                      <div>
                        <h3>S3 兼容存储</h3>
                        <p className="text-xs text-muted-foreground">备份到 AWS S3、MinIO、阿里云 OSS 等 S3 兼容对象存储</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4 rounded-xl border bg-muted/30 p-4">
                      {(
                        [
                          ["endpoint", "Endpoint（服务端点）", "https://s3.amazonaws.com"],
                          ["accessKey", "Access Key", "AKIA…"],
                          ["bucket", "Bucket 名称", "vessel-backup"],
                          ["region", "区域", "us-east-1"],
                          ["prefix", "路径前缀", "请输入"]
                        ] as const
                      ).map(([key, label, placeholder]) => (
                        <label
                          key={key}
                          className={`text-xs ${["endpoint", "bucket"].includes(key) ? "col-span-2" : ""}`}
                        >
                          {label}
                          <Input
                            type={key === "accessKey" ? "password" : "text"}
                            autoComplete="off"
                            className="mt-2 !w-full"
                            value={draft.backup[key]}
                            placeholder={placeholder}
                            onChange={(e) => backup(key, e.target.value)}
                          />
                        </label>
                      ))}
                      <label className="col-start-2 row-start-2 text-xs">
                        Secret Key
                        <Input
                          className="mt-2 !w-full"
                          type="password"
                          autoComplete="new-password"
                          placeholder="输入 Secret Key"
                          value={secret ?? (draft.backup.hasSecret ? "•".repeat(draft.backup.secretLength || 0) : "")}
                          onFocus={(event) => event.target.select()}
                          onChange={(e) => setSecret(e.target.value)}
                        />
                        {draft.backup.secretUnavailable && secret === undefined && <p className="mt-2 text-xs text-amber-600">已保存的凭据暂时无法解密，请重新输入 Secret Key；主题和其他设置仍可使用。</p>}
                      </label>
                      <div className="col-span-2">
                        <Button
                          variant="outline"
                          disabled={busy || !saved}
                          onClick={() =>
                            void run(async () => {
                              await window.electronAPI.testBackup(draft.backup, secret)
                              toast.success("连接成功，存储桶可访问")
                            })
                          }
                        >
                          测试连接
                        </Button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-card">
                    <Row
                      title="开启同步"
                      description="仅对当前工作区生效；开启后显示底部同步状态"
                    >
                      <Switch
                        aria-label="开启同步"
                        disabled={!draft.backup.workspacePath}
                        checked={!!draft.backup.enabled}
                        onCheckedChange={(value) => backup("enabled", value)}
                      />
                    </Row>
                    <Row
                      title="同步排除规则"
                      description="只影响同步，不隐藏工作区文件。file 匹配文件，folder 匹配文件夹及其内容；支持 * 和 ? 通配符。"
                    >
                      <div className="w-[360px] max-w-full">
                        <textarea
                          aria-label="同步排除规则"
                          rows={3}
                          className="w-full resize-y rounded-md border bg-background p-2 font-mono text-xs"
                          placeholder="{file:a,b,c;folder:d}"
                          value={draft.backup.syncExcludeRules ?? ""}
                          onChange={(event) => backup("syncExcludeRules", event.target.value)}
                        />
                        <p className="mt-2 break-all text-xs text-muted-foreground">
                          {"{file:a,b,c},{folder:d}"} 与 {"{file:a,b,c;folder:d}"} 等效。文件名包含扩展名，如 {"{file:*.log;folder:images,img}"}。
                        </p>
                      </div>
                    </Row>
                    <Row
                      title="同步诊断日志"
                      description="记录同步阶段、文件操作、排除结果和错误，最多保留 1000 条。"
                    >
                      <Switch
                        aria-label="同步诊断日志"
                        checked={!!draft.backup.logEnabled}
                        onCheckedChange={(value) => backup("logEnabled", value)}
                      />
                    </Row>
                    <Row
                      title="同步方向"
                      description="双向同步可在设备之间上传和下载更新。"
                    >
                      <Select
                        value={draft.backup.direction ?? "bidirectional"}
                        onValueChange={(value) => backup("direction", value as "push" | "pull" | "bidirectional")}
                      >
                        <SelectTrigger aria-label="同步方向">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="settings-select-popup">
                          <SelectItem value="bidirectional">双向同步</SelectItem>
                          <SelectItem value="push">仅上传备份</SelectItem>
                          <SelectItem value="pull">仅下载更新</SelectItem>
                        </SelectContent>
                      </Select>
                    </Row>
                    <Row
                      title="并发文件数"
                      description="网络延迟较高时可提高并发；默认 8。"
                    >
                      <Select
                        value={String(draft.backup.concurrency ?? 8)}
                        onValueChange={(value) => backup("concurrency", Number(value))}
                      >
                        <SelectTrigger aria-label="并发文件数">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="settings-select-popup">
                          {[2, 4, 8, 16, 32].map((value) => (
                            <SelectItem
                              key={value}
                              value={String(value)}
                            >
                              {value} 个文件
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Row>
                    <Row
                      title="冲突处理"
                      description="双方都修改时，默认保留较新版本；也可以选择保留双方生成冲突副本。"
                    >
                      <Select
                        value={draft.backup.conflictStrategy ?? "keep-newer"}
                        onValueChange={(value) => backup("conflictStrategy", value as "keep-both" | "keep-newer" | "keep-larger" | "error")}
                      >
                        <SelectTrigger aria-label="冲突处理">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="settings-select-popup">
                          <SelectItem value="keep-newer">保留较新版本</SelectItem>
                          <SelectItem value="keep-both">保留双方</SelectItem>
                          <SelectItem value="keep-larger">保留较大版本</SelectItem>
                          <SelectItem value="error">发现冲突时停止</SelectItem>
                        </SelectContent>
                      </Select>
                    </Row>
                    <Row
                      title="同步删除"
                      description="关闭时，双向同步会重新下载本地已删除的远端文件。开启后，仅传播已同步且另一端未修改的删除；同步删除本地文件时移入 .vessel/trash。"
                    >
                      <Switch
                        aria-label="同步删除"
                        checked={!!draft.backup.propagateDeletes}
                        onCheckedChange={(value) => backup("propagateDeletes", value)}
                      />
                    </Row>
                    <Row
                      title="批量删除保护"
                      description="计划删除比例超过阈值时中止；先预览计划。100% 表示不限制比例。"
                    >
                      <Select
                        value={String(draft.backup.deleteThresholdPercent ?? 20)}
                        onValueChange={(value) => backup("deleteThresholdPercent", Number(value))}
                      >
                        <SelectTrigger aria-label="批量删除保护">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="settings-select-popup">
                          {[10, 20, 50, 100].map((value) => (
                            <SelectItem
                              key={value}
                              value={String(value)}
                            >
                              {value}%
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Row>
                    <Row
                      title="跳过大文件"
                      description="超过此大小的文件不参与同步；0 表示不限制，单位 MB。"
                    >
                      <Input
                        aria-label="跳过大文件"
                        type="number"
                        min={0}
                        max={5120}
                        value={draft.backup.maxFileSizeMB ?? 0}
                        onChange={(event) => backup("maxFileSizeMB", Number(event.target.value))}
                      />
                    </Row>
                    <Row
                      title="保存后同步"
                      description="文件变更后等待 1.5 秒合并操作，再同步当前工作区。"
                    >
                      <Switch
                        aria-label="保存后同步"
                        checked={!!draft.backup.syncOnSave}
                        onCheckedChange={(value) => backup("syncOnSave", value)}
                      />
                    </Row>
                    <Row
                      title="定时同步"
                      description="按下方频率检查本地和远端变化，遵循所选同步方向。"
                    >
                      <Switch
                        aria-label="自动备份"
                        disabled={!draft.backup.enabled}
                        checked={draft.backup.automatic}
                        onCheckedChange={(value) => backup("automatic", value)}
                      />
                    </Row>
                    <div className="p-5">
                      <label className="block rounded-xl border bg-muted/30 p-4 text-xs">
                        <span className="mb-3 flex items-center gap-2 text-muted-foreground">
                          <Clock className="size-4" />
                          更新频率
                        </span>
                        <Select
                          value={String(draft.backup.minutes)}
                          onValueChange={(value) => backup("minutes", Number(value) as 5 | 10 | 30)}
                        >
                          <SelectTrigger aria-label="更新频率">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="settings-select-popup">
                            {[5, 10, 30].map((value) => (
                              <SelectItem
                                key={value}
                                value={String(value)}
                              >
                                {value} 分钟
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>
                      <div className="mt-4 flex items-center gap-3 rounded-xl border p-4">
                        <CheckCircle2 className={`size-6 ${status.time && !status.error ? "text-green-600" : "text-muted-foreground"}`} />
                        <div className="min-w-0 flex-1">
                          <h3>
                            {status.running
                              ? status.progress
                                ? status.progress.phase === "remote"
                                  ? "正在读取远端列表…"
                                  : status.progress.phase === "hashing"
                                    ? `正在检查本地文件… ${status.progress.completed}/${status.progress.total}`
                                    : status.progress.phase === "planning"
                                      ? `正在生成同步计划… ${status.progress.completed}/${status.progress.total}`
                                      : `正在同步… ${status.progress.completed}/${status.progress.total}`
                                : "正在扫描…"
                              : status.error
                                ? "上次同步失败"
                                : status.time
                                  ? status.conflicts?.length
                                    ? "同步完成，已处理冲突"
                                    : "上次同步成功"
                                  : "尚未执行备份"}
                          </h3>
                          <p className="break-all text-xs text-muted-foreground">
                            {status.running
                              ? status.progress
                                ? `${status.progress.path || "正在准备"} · ${(status.progress.bytes / 1024 ** 2).toFixed(1)} MB · ${(status.progress.bytes / 1024 ** 2 / Math.max(1, (status.progress.elapsedMs ?? 0) / 1000)).toFixed(2)} MB/s`
                                : "正在扫描本地文件"
                              : status.error ||
                                (status.time
                                  ? `${new Date(status.time).toLocaleString()} · ${(((status.size || 0) + (status.downloadSize || 0)) / 1024 ** 2).toFixed(1)} MB · ${status.changed ?? 0} 个上传 · ${status.downloaded ?? 0} 个下载 · ${status.deleted ?? 0} 个删除 · ${((status.durationMs ?? 0) / 1000).toFixed(1)} 秒${status.conflicts?.length ? ` · ${status.conflicts.length} 个冲突处理：${status.conflicts.join("、")}` : ""} · S3`
                                  : "先保存存储配置，再执行备份")}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          disabled={busy || status.running || !saved || !draft.backup.enabled || !draft.backup.workspacePath}
                          onClick={() =>
                            void run(async () => {
                              if (dirty) {
                                const next = await window.electronAPI.saveSettings(draft, secret)
                                setDraft(next)
                                setSaved(next)
                                setSecret(undefined)
                                applyAppearance(next)
                                window.dispatchEvent(new Event("vessel:settings-saved"))
                              }
                              setPreview(await window.electronAPI.previewBackup())
                              setPreviewLimit(100)
                            })
                          }
                        >
                          预览计划
                        </Button>
                        <Button
                          variant="outline"
                          disabled={busy || status.running || !saved || !draft.backup.enabled || !draft.backup.workspacePath}
                          onClick={() =>
                            void run(async () => {
                              if (dirty) {
                                const next = await window.electronAPI.saveSettings(draft, secret)
                                setDraft(next)
                                setSaved(next)
                                setSecret(undefined)
                                applyAppearance(next)
                                window.dispatchEvent(new Event("vessel:settings-saved"))
                              }
                              setStatus(await window.electronAPI.runBackup())
                            })
                          }
                        >
                          <Download className="size-4" />
                          立即同步
                        </Button>
                      </div>
                      <SyncDiagnosticsPanel
                        key={draft.backup.workspacePath}
                        workspace={draft.backup.workspacePath}
                        running={status.running}
                      />
                      {preview && (
                        <div className="mt-4 rounded-xl border p-4">
                          <h3>同步计划预览</h3>
                          <p className="mt-1 text-xs text-muted-foreground">仅预览，不修改文件。{preview.plan?.filter((item) => item.action !== "equal").length ?? 0} 个待处理文件。</p>
                          <div className="mt-3 max-h-64 overflow-auto">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr>
                                  <th className="p-2">文件</th>
                                  <th className="p-2">操作</th>
                                  <th className="p-2">原因</th>
                                </tr>
                              </thead>
                              <tbody>
                                {preview.plan
                                  ?.filter((item) => item.action !== "equal")
                                  .slice(0, previewLimit)
                                  .map((item) => (
                                    <tr
                                      key={item.path}
                                      className="border-t"
                                    >
                                      <td className="break-all p-2">{item.path}</td>
                                      <td className="whitespace-nowrap p-2">{({ upload: "上传", download: "下载", merge: "自动合并", "delete-local": "移入本地回收目录", "delete-remote": "删除远端", conflict: "处理冲突", skip: "跳过" } as Record<string, string>)[item.action] || item.action}</td>
                                      <td className="p-2">{item.reason}</td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </div>
                          {(preview.plan?.filter((item) => item.action !== "equal").length ?? 0) > previewLimit && (
                            <Button
                              variant="outline"
                              className="mt-3"
                              onClick={() => setPreviewLimit((current) => current + 100)}
                            >
                              查看更多文件
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </main>
        </ScrollArea>
      </div>
    </div>
  )
}
