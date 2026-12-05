import { ScrollArea } from "@/components/ui/scroll-area"
import { selectTransit, useTransit } from "@/components/transit/state"
import { WorkspaceFilePicker } from "@/components/workspace-file-picker"
import type { FilePickerWorkspace, FilePickerRequest } from "@/components/workspace-file-picker/types"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command"
import { useDarkAppearance } from "@/hooks/use-dark-appearance"
import { focusActivity } from "@/features/activity-dock/state"
import { useBrowserChrome } from "@/pages/browser/use-browser-chrome"
import { openBrowserActivity, openInAppBrowser, toURL } from "@/lib/app-browser"
import { applyAppearance } from "@/pages/settings/appearance"
import { useRouter } from "@vessel/react-router"
import { commandShortcutIds, matchesShortcut, shortcutLabel } from "@vessel/utils"
import { Bug, ExternalLink, Eye, EyeOff, Globe, RotateCw, RotateCcw, FileSearch, FolderOpen, Moon, Sun, PanelLeftOpen, PanelLeftClose, PanelTopClose, PanelTopOpen, Maximize, Minimize, SlidersHorizontal, Settings, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

/** Renders the command palette component. */
export function CommandPalette() {
  const router = useRouter()
  const dark = useDarkAppearance()
  const browserChrome = useBrowserChrome(true)
  const browserCommandCleanup = useRef<(() => void) | undefined>(undefined)
  const browserCommandSelected = useRef(false)
  useEffect(() => () => browserCommandCleanup.current?.(), [])
  const { selected: selectedTransit } = useTransit()
  const [finderOpen, setFinderOpen] = useState(false)
  const [finderWorkspace, setFinderWorkspace] = useState<FilePickerWorkspace | null>(null)
  const [open, setOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState<boolean | null>(null)
  const [search, setSearch] = useState("")
  const [previousOpen, setPreviousOpen] = useState(open)
  if (previousOpen !== open) {
    setPreviousOpen(open)
    if (open) setSidebarOpen(null)
    else setSearch("")
  }
  useEffect(() => {
    if (!open) return
    window.dispatchEvent(new CustomEvent("vessel:request-sidebar-state", { detail: setSidebarOpen }))
  }, [open])
  const changeSidebar = (expanded: boolean) => {
    window.dispatchEvent(new CustomEvent("vessel:set-sidebar-open", { detail: expanded }))
    setOpen(false)
  }
  const [visible, setVisible] = useState(() => localStorage.getItem("vessel-control-visible") === "true")

  /** Performs the choose operation. */
  const choose = (value: boolean) => {
    localStorage.setItem("vessel-control-visible", String(value))
    setVisible(value)
    window.dispatchEvent(new Event("vessel-control-visibility"))
    setOpen(false)
  }

  /** Toggles light / dark appearance. */
  const toggleTheme = () => {
    setOpen(false)
    void window.electronAPI
      ?.getSettings()
      .then(async (settings) => {
        const nextTheme = document.documentElement.classList.contains("dark") ? "light" : "dark"
        const saved = await window.electronAPI.saveSettings({ ...settings, theme: nextTheme })
        applyAppearance(saved)
        window.dispatchEvent(new Event("vessel:settings-saved"))
      })
      .catch((error) => toast.error(String(error)))
  }
  const findWorkspaceFiles = () => {
    setFinderWorkspace(null)
    const provide: FilePickerRequest = Object.assign((value: FilePickerWorkspace) => {
      if ((value.scope ?? "workspace") === "workspace") setFinderWorkspace(value)
    }, { scope: "workspace" as const })
    window.dispatchEvent(new CustomEvent("vessel:request-workspace-files", { detail: provide }))
    setOpen(false)
    setFinderOpen(true)
  }
  const selectWorkspace = () => {
    setOpen(false)
    void router.push({ name: "welcome" })
  }
  const visitLink = () => {
    setFinderOpen(false)
    setSearch("https://")
    setOpen(true)
  }
  const restartApp = () => {
    setOpen(false)
    void window.electronAPI?.reportCrash?.(false)
    if (window.electronAPI?.relaunchApp) void window.electronAPI.relaunchApp()
    else window.location.reload()
  }
  const reloadApp = () => {
    setOpen(false)
    window.location.reload()
  }
  const browserCommand = (eventName: string) => {
    browserCommandCleanup.current?.()
    browserCommandSelected.current = true
    setOpen(false)
    // A browser opened for the first time may still be loading its lazy route.
    // Wait for its chrome state before sending the action to its listeners.
    let frame = 0
    const cleanup = () => {
      window.removeEventListener("vessel-browser-chrome-state", ready)
      window.clearTimeout(timeout)
      cancelAnimationFrame(frame)
    }
    const ready = () => {
      window.removeEventListener("vessel-browser-chrome-state", ready)
      window.clearTimeout(timeout)
      frame = requestAnimationFrame(() => {
        focusActivity("browser")
        window.dispatchEvent(new Event(eventName))
      })
    }
    const timeout = window.setTimeout(() => {
      cleanup()
      toast.error("浏览器尚未准备好，请稍后重试")
    }, 10000)
    browserCommandCleanup.current = cleanup
    window.addEventListener("vessel-browser-chrome-state", ready)
    void Promise.resolve(openBrowserActivity(path => router.push(path))).catch(() => cleanup())
    window.dispatchEvent(new Event("vessel-browser-request-chrome-state"))
  }
  useEffect(() => {
    const execute = (command = "command") => {
      switch (command) {
        case "command": setOpen((value) => !value); break
        case "selectWorkspace": selectWorkspace(); break
        case "findWorkspaceFiles": findWorkspaceFiles(); break
        case "openBrowser":
          setOpen(false)
          setFinderOpen(false)
          void openBrowserActivity(path => router.push(path))
          break
        case "openWorkspace": {
          setOpen(false)
          setFinderOpen(false)
          let restored = false
          const provide: FilePickerRequest = Object.assign((workspace: FilePickerWorkspace) => {
            if (restored) return
            const file = workspace.files.find((item) => item.path === workspace.activePath)
            if (!file) return
            restored = true
            workspace.openFile(file)
          }, { scope: "workspace" as const })
          window.dispatchEvent(new CustomEvent("vessel:request-workspace-files", { detail: provide }))
          if (!restored) void router.push("/editor")
          break
        }
        case "openApi":
          setOpen(false)
          setFinderOpen(false)
          void router.push("/api-client")
          break
        case "openGit":
          setOpen(false)
          setFinderOpen(false)
          void router.push("/git")
          break
        case "openResources":
          setOpen(false)
          setFinderOpen(false)
          void router.push("/resources")
          break
        case "openDevtools":
          setOpen(false)
          setFinderOpen(false)
          void router.push("/devtools")
          break
        case "openTranslate":
          setOpen(false)
          setFinderOpen(false)
          void router.push("/devtools/translate")
          break
        case "visitLink": visitLink(); break
        case "reloadApp": reloadApp(); break
        case "toggleTheme": toggleTheme(); break
        case "showControls": choose(true); break
        case "hideControls": choose(false); break
      }
    }
    const key = (event: KeyboardEvent) => {
      const command = commandShortcutIds.find((id) => matchesShortcut(event, id))
      if (!command) return
      // ⌘K already inserts a link while editing Markdown.
      if (command === "visitLink" && event.target instanceof Element && event.target.closest(".vditor-reset")) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!event.repeat) execute(command)
    }
    window.addEventListener("keydown", key, true)
    const off = window.electronAPI.onCommandPalette?.(execute)
    return () => {
      window.removeEventListener("keydown", key, true)
      off?.()
    }
  })
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const keyHint = (id: typeof commandShortcutIds[number]) => <CommandShortcut>{shortcutLabel(id, mac)}</CommandShortcut>
  const url = toURL(search)
  return (
    <>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={event => {
          if (browserCommandSelected.current) {
            event.preventDefault()
            browserCommandSelected.current = false
          }
        }}
      >
        <CommandInput
          autoFocus
          placeholder="输入命令或链接…"
          value={search}
          onValueChange={setSearch}
        />
        <ScrollArea type="hover" scrollHideDelay={0} className="vessel-command-scroll min-h-0">
        <CommandList className="!max-h-none !overflow-visible">
          <CommandEmpty>没有匹配的命令</CommandEmpty>
          {url && (
            <CommandGroup
              heading="链接"
              forceMount
            >
              <CommandItem
                forceMount
                value={`访问链接 ${search}`}
                onSelect={() => {
                  setOpen(false)
                  openInAppBrowser(url, (path) => router.push(path))
                }}
              >
                <Globe />
                <span className="min-w-0 flex-1 truncate">
                  在内置浏览器访问 <span className="text-stone-400">{url}</span>
                </span>
              </CommandItem>
              <CommandItem
                forceMount
                value={`默认浏览器打开 ${search}`}
                onSelect={() => {
                  setOpen(false)
                  void window.electronAPI.openExternal(url)
                }}
              >
                <ExternalLink />
                <span className="min-w-0 flex-1 truncate">在默认浏览器打开</span>
              </CommandItem>
            </CommandGroup>
          )}
          <CommandGroup heading="常用">
            <CommandItem value="打开设置页面 设置 偏好 settings preferences" onSelect={() => { setOpen(false); void router.push("/settings") }}>
              <Settings />
              打开设置页面
            </CommandItem>
            <CommandItem value="打开调试页面 调试 性能监控 debug diagnostics performance" onSelect={() => { setOpen(false); void router.push("/debug") }}>
              <Bug />
              打开调试页面
            </CommandItem>
            <CommandItem
              value="选择工作区 切换工作区 欢迎页 workspace welcome"
              onSelect={selectWorkspace}
            >
              <FolderOpen />
              选择工作区
              {keyHint("selectWorkspace")}
            </CommandItem>
            <CommandItem
              value="查找工作区文件 搜索文件 find file"
              onSelect={findWorkspaceFiles}
            >
              <FileSearch />
              查找工作区文件
              {keyHint("findWorkspaceFiles")}
            </CommandItem>
            {!url && (
              <CommandItem
                value="访问链接 打开网址 url"
                onSelect={visitLink}
              >
                <Globe />
                访问链接…
                {keyHint("visitLink")}
              </CommandItem>
            )}
            <CommandItem
              value="刷新页面 reload"
              onSelect={reloadApp}
            >
              <RotateCw />
              刷新页面
              {keyHint("reloadApp")}
            </CommandItem>
            <CommandItem value="重启应用 重启 Vessel restart relaunch" onSelect={restartApp}>
              <RotateCcw />
              重启应用
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="浏览器">
            <CommandItem value="浏览器全屏 退出浏览器全屏 browser fullscreen" onSelect={() => browserCommand("vessel-browser-toggle-fullscreen")}>
              {browserChrome.browserFullscreen ? <Minimize /> : <Maximize />}
              {browserChrome.browserFullscreen ? "退出浏览器全屏" : "浏览器全屏"}
            </CommandItem>
            <CommandItem value="折叠浏览器搜索栏 展开浏览器搜索栏 地址栏 browser toolbar" onSelect={() => browserCommand("vessel-browser-toggle-toolbar")}>
              {browserChrome.toolbarCollapsed ? <PanelTopOpen /> : <PanelTopClose />}
              {browserChrome.toolbarCollapsed ? "展开浏览器搜索栏" : "折叠浏览器搜索栏"}
            </CommandItem>
            <CommandItem value="浏览器快捷操作 browser quick controls" onSelect={() => browserCommand("vessel-browser-open-quick-controls")}>
              <SlidersHorizontal />
              浏览器快捷操作
              {(browserChrome.toolbarCollapsed || browserChrome.browserFullscreen) && <CommandShortcut>{shortcutLabel("browserQuickControls", mac)}</CommandShortcut>}
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="界面">
            <CommandItem
              value="关闭中转站 隐藏中转站 close hide transit"
              disabled={selectedTransit === null}
              onSelect={() => { selectTransit(null); setOpen(false) }}
            >
              <X />
              关闭中转站
            </CommandItem>
            <CommandItem value="展开侧边栏 显示侧边栏 expand show sidebar" disabled={sidebarOpen === null || sidebarOpen} onSelect={() => changeSidebar(true)}>
              <PanelLeftOpen />
              展开侧边栏
            </CommandItem>
            <CommandItem value="收起侧边栏 隐藏侧边栏 collapse hide sidebar" disabled={sidebarOpen === null || !sidebarOpen} onSelect={() => changeSidebar(false)}>
              <PanelLeftClose />
              收起侧边栏
            </CommandItem>
            <CommandItem
              value="切换主题 切换深色主题 切换浅色主题 theme dark light toggle"
              onSelect={toggleTheme}
            >
              {dark ? <Sun /> : <Moon />}
              切换主题
              {keyHint("toggleTheme")}
            </CommandItem>
            <CommandItem
              value="显示控制按钮"
              disabled={visible}
              onSelect={() => choose(true)}
            >
              <Eye />
              显示控制按钮
              {keyHint("showControls")}
            </CommandItem>
            <CommandItem
              value="关闭控制按钮"
              disabled={!visible}
              onSelect={() => choose(false)}
            >
              <EyeOff />
              关闭控制按钮
              {keyHint("hideControls")}
            </CommandItem>
          </CommandGroup>
        </CommandList>
        </ScrollArea>
      </CommandDialog>
      {finderOpen && (
        <WorkspaceFilePicker
          workspace={finderWorkspace}
          onClose={() => setFinderOpen(false)}
        />
      )}
    </>
  )
}
