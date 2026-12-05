import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ShortcutSettings } from "@/pages/settings/components/shortcuts/components/shortcut-settings"
import { CommandPalette } from "@/components/command-palette"
import { focusActivity, getActivityDockState } from "@/features/activity-dock/state"
import { attachResourceBrowser, detachResourceBrowser, getResourceBrowser, setResourceContent, showResourceLayer } from "@/features/resource-browser/state"

const navigation = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("@vessel/react-router", () => ({ useRouter: () => navigation }))

describe("CommandPalette theme toggle", () => {
  beforeEach(() => {
    navigation.push.mockReset()
    vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
    window.HTMLElement.prototype.scrollIntoView = vi.fn()
    document.documentElement.classList.remove("dark")
    const mockSettings = {
      theme: "light",
      fontSize: 14,
      font: "sans-serif",
      accent: "#16a34a"
    }

    window.electronAPI = {
      ...window.electronAPI,
      getSettings: vi.fn().mockResolvedValue(mockSettings),
      saveSettings: vi.fn().mockImplementation((settings) => Promise.resolve(settings)),
      setWindowAppearance: vi.fn().mockResolvedValue(undefined),
      onCommandPalette: vi.fn().mockReturnValue(() => {})
    } as any
  })

  afterEach(() => {
    cleanup()
    detachResourceBrowser()
    setResourceContent(null, null)
    focusActivity(undefined)
    document.documentElement.classList.remove("dark")
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("opens the debugging page from the common commands", async () => {
    render(<CommandPalette />)
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", metaKey: true })))
    fireEvent.change(await screen.findByPlaceholderText("输入命令或链接…"), { target: { value: "调试" } })
    fireEvent.click(await screen.findByText("打开调试页面"))
    expect(navigation.push).toHaveBeenCalledWith("/debug")
    expect(screen.queryByPlaceholderText("输入命令或链接…")).toBeNull()
  })

  it.each([
    ["浏览器全屏", "vessel-browser-toggle-fullscreen"],
    ["折叠浏览器搜索栏", "vessel-browser-toggle-toolbar"],
    ["浏览器快捷操作", "vessel-browser-open-quick-controls"],
  ])("opens the browser and waits until it is ready for %s", async (label, eventName) => {
    const action = vi.fn()
    window.addEventListener(eventName, action)
    try {
      render(<CommandPalette />)
      fireEvent.keyDown(window, { key: "p", ctrlKey: true })
      fireEvent.click(await screen.findByText(label))
      expect(navigation.push).toHaveBeenCalledWith("/browser")
      expect(action).not.toHaveBeenCalled()
      expect(screen.queryByPlaceholderText("输入命令或链接…")).toBeNull()
      act(() => window.dispatchEvent(new CustomEvent("vessel-browser-chrome-state", { detail: { browserFullscreen: false, toolbarCollapsed: false } })))
      await waitFor(() => expect(action).toHaveBeenCalledOnce())
      act(() => window.dispatchEvent(new CustomEvent("vessel-browser-chrome-state", { detail: { browserFullscreen: true, toolbarCollapsed: true } })))
      expect(action).toHaveBeenCalledOnce()
    } finally { window.removeEventListener(eventName, action) }
  })

  it("opens the main browser and reflects its current chrome state", async () => {
    const provide = () => window.dispatchEvent(new CustomEvent("vessel-browser-chrome-state", { detail: { browserFullscreen: true, toolbarCollapsed: true } }))
    window.addEventListener("vessel-browser-request-chrome-state", provide)
    const action = vi.fn()
    window.addEventListener("vessel-browser-toggle-fullscreen", action)
    try {
      render(<CommandPalette />)
      fireEvent.keyDown(window, { key: "p", ctrlKey: true })
      expect(await screen.findByText("展开浏览器搜索栏")).toBeTruthy()
      fireEvent.click(screen.getByText("退出浏览器全屏"))
      await waitFor(() => expect(action).toHaveBeenCalledOnce())
      expect(navigation.push).toHaveBeenCalledWith("/browser")
      expect(getActivityDockState().focused).toBe("browser")
    } finally {
      window.removeEventListener("vessel-browser-request-chrome-state", provide)
      window.removeEventListener("vessel-browser-toggle-fullscreen", action)
    }
  })

  it("relaunches the application from the command menu and closes the menu", async () => {
    const relaunch = vi.fn().mockResolvedValue(undefined)
    const report = vi.fn().mockResolvedValue(undefined)
    window.electronAPI.relaunchApp = relaunch
    window.electronAPI.reportCrash = report
    render(<CommandPalette />)
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", metaKey: true })))
    fireEvent.change(await screen.findByPlaceholderText("输入命令或链接…"), { target: { value: "重启" } })
    fireEvent.click(await screen.findByText("重启应用"))
    expect(report).toHaveBeenCalledWith(false)
    expect(relaunch).toHaveBeenCalledOnce()
    expect(screen.queryByPlaceholderText("输入命令或链接…")).toBeNull()
  })

  it("uses ScrollArea and keeps keyboard selection scrolling", async () => {
    render(<CommandPalette />)
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", metaKey: true })) })
    const input = await screen.findByPlaceholderText("输入命令或链接…")
    const list = screen.getByRole("listbox")
    expect(list.closest("[data-radix-scroll-area-viewport]")).not.toBeNull()
    const before = list.querySelector('[aria-selected="true"]')?.getAttribute("data-value")
    fireEvent.keyDown(input, { key: "ArrowDown" })
    await waitFor(() => expect(list.querySelector('[aria-selected="true"]')?.getAttribute("data-value")).not.toBe(before))
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled()
  })

  it("renders '切换主题' command and toggles from light to dark", async () => {
    const settingsSavedListener = vi.fn()
    window.addEventListener("vessel:settings-saved", settingsSavedListener)

    render(<CommandPalette />)

    // Open command palette with shortcut (Cmd/Ctrl + P)
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", metaKey: true }))
    })

    // Find "切换主题" command item
    const toggleItem = await screen.findByText("切换主题")
    expect(toggleItem).toBeDefined()

    // Select the command
    await act(async () => {
      fireEvent.click(toggleItem)
    })

    await waitFor(() => {
      expect(window.electronAPI.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ theme: "dark" })
      )
      expect(document.documentElement.classList.contains("dark")).toBe(true)
      expect(settingsSavedListener).toHaveBeenCalled()
    })

    window.removeEventListener("vessel:settings-saved", settingsSavedListener)
  })

  it("toggles from dark to light when current theme is dark", async () => {
    document.documentElement.classList.add("dark")

    render(<CommandPalette />)

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", metaKey: true }))
    })

    const toggleItem = await screen.findByText("切换主题")
    expect(toggleItem).toBeDefined()

    await act(async () => {
      fireEvent.click(toggleItem)
    })

    await waitFor(() => {
      expect(window.electronAPI.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ theme: "light" })
      )
      expect(document.documentElement.classList.contains("dark")).toBe(false)
    })
  })
  it("offers to show the control button when no visibility preference is saved", async () => {
    localStorage.removeItem("vessel-control-visible")
    render(<CommandPalette />)
    fireEvent.keyDown(window, { key: "p", ctrlKey: true })
    const show = await screen.findByRole("option", { name: /显示控制按钮/ })
    const hide = screen.getByRole("option", { name: /关闭控制按钮/ })
    expect(show.getAttribute("aria-disabled")).toBe("false")
    expect(hide.getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(show)
    expect(localStorage.getItem("vessel-control-visible")).toBe("true")
    fireEvent.keyDown(window, { key: "p", ctrlKey: true })
    expect((await screen.findByRole("option", { name: /显示控制按钮/ })).getAttribute("aria-disabled")).toBe("true")
  })

  it("runs theme, control visibility, file search and link commands directly from shortcuts", async () => {
    localStorage.removeItem("vessel-control-visible")
    render(<CommandPalette />)
    fireEvent.keyDown(window, { key: "j", ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true))
    fireEvent.keyDown(window, { key: "u", ctrlKey: true, shiftKey: true })
    expect(localStorage.getItem("vessel-control-visible")).toBe("false")
    fireEvent.keyDown(window, { key: "y", ctrlKey: true, shiftKey: true })
    expect(localStorage.getItem("vessel-control-visible")).toBe("true")
    fireEvent.keyDown(window, { key: "f", ctrlKey: true, shiftKey: true })
    expect(await screen.findByRole("textbox", { name: "搜索工作区文件" })).toBeTruthy()
    fireEvent.keyDown(window, { key: "k", ctrlKey: true })
    expect(await screen.findByPlaceholderText("输入命令或链接…")).toHaveProperty("value", "https://")
  })
  it("shows shortcuts in the menu and handles commands forwarded from browser guests", async () => {
    render(<CommandPalette />)
    fireEvent.keyDown(window, { key: "p", ctrlKey: true })
    expect(await screen.findByText(/Shift.*E/)).toBeTruthy()
    const callback = vi.mocked(window.electronAPI.onCommandPalette).mock.calls.at(-1)![0]
    act(() => callback("hideControls"))
    expect(localStorage.getItem("vessel-control-visible")).toBe("false")
  })

  it.each([false, true])("routes the browser shortcut to its current owner (embedded=%s)", embedded => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }))
    if (embedded) {
      setResourceContent(document.createElement("div"), { left: 200, top: 40, width: 1000, height: 700 })
      attachResourceBrowser()
      showResourceLayer("resources")
    }
    render(<CommandPalette />)
    const execute = vi.mocked(window.electronAPI.onCommandPalette).mock.calls.at(-1)![0]
    act(() => execute("openBrowser"))
    expect(navigation.push).toHaveBeenCalledWith(embedded ? "/resources" : "/browser")
    if (embedded) expect(getResourceBrowser().front).toBe("browser")
  })

  it("lists all seven command shortcuts in settings", () => {
    render(<ShortcutSettings />)
    for (const label of ["选择工作区", "查找工作区文件", "访问链接", "刷新页面", "切换主题", "显示控制按钮", "关闭控制按钮"]) {
      expect(screen.getByText(label)).toBeTruthy()
    }
  })

  it("searches the workspace even when a resource project responds afterward", async () => {
    const readWorkspaceDirectory = vi.fn(async (root: string) => [{ path: `${root}/note.md`, name: "note.md", type: "file" }])
    Object.assign(window.electronAPI, { readWorkspaceDirectory })
    const provide = (event: Event) => {
      const callback = (event as CustomEvent).detail
      expect(callback.scope).toBe("workspace")
      callback({ scope: "workspace", root: "/notes", files: [], openFile: vi.fn() })
      callback({ scope: "resources", root: "/project", files: [], openFile: vi.fn() })
    }
    window.addEventListener("vessel:request-workspace-files", provide)
    try {
      render(<CommandPalette />)
      const execute = vi.mocked(window.electronAPI.onCommandPalette).mock.calls.at(-1)![0]
      act(() => execute("findWorkspaceFiles"))
      await waitFor(() => expect(readWorkspaceDirectory).toHaveBeenCalledWith("/notes", "/notes", { includeIgnored: true }))
      expect(readWorkspaceDirectory.mock.calls.some(([root]) => root === "/project")).toBe(false)
    } finally { window.removeEventListener("vessel:request-workspace-files", provide) }
  })

})
