import { startFullESearchCapture, toggleFullESearchPins } from './esearch-full'
import { fullscreenPreviewWindow } from './preview-fullscreen'
import { generalSettings, settingsEvents } from '@main/settings/settings'
import { app, desktopCapturer, dialog, globalShortcut, shell, systemPreferences } from 'electron'
let capturing = false
let requestedScreenAccess = false

async function promptScreenCapturePermission() {
  const { response } = await dialog.showMessageBox({
    type: 'warning', title: '需要屏幕录制权限', message: '请允许 Vessel 录制屏幕',
    detail: '在系统设置 → 隐私与安全性 → 屏幕与系统音频录制中开启权限，然后完全退出并重新打开 Vessel。',
    buttons: ['打开系统设置', '取消'], cancelId: 1
  })
  if (response === 0) await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
}

async function canCaptureDesktop() {
  if (process.platform !== 'darwin' || systemPreferences.getMediaAccessStatus('screen') === 'granted') return true
  if (!requestedScreenAccess) {
    requestedScreenAccess = true
    // Give macOS a real capture request so it can register Vessel in the permission list.
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {})
  }
  // An unapproved capture may return desktop wallpaper instead of reporting an error.
  return systemPreferences.getMediaAccessStatus('screen') === 'granted'
}

/** The complete original eSearch module runs inside this Electron process. */
export async function startScreenshot(previewSource?: Electron.WebContents) {
  if (capturing) return
  capturing = true
  try {
    let image: Buffer | undefined
    if (previewSource) {
      await fullscreenPreviewWindow(previewSource)
      image = (await previewSource.capturePage()).toPNG()
    } else if (!(await canCaptureDesktop())) {
      await promptScreenCapturePermission()
      return
    }
    await startFullESearchCapture(image)
  } catch (error) {
    console.error('[screenshot] eSearch failed', error)
    const permission = process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : undefined
    if (!previewSource && permission && permission !== 'granted') {
      await promptScreenCapturePermission()
    } else dialog.showErrorBox('截图模块启动失败', error instanceof Error ? error.message : String(error))
  } finally { capturing = false }
}

/** Opens macOS Accessibility settings when global shortcuts cannot register. */
async function promptScreenshotShortcutHelp(key: string) {
  const trusted = process.platform === "darwin" ? systemPreferences.isTrustedAccessibilityClient(false) : true
  const { response } = await dialog.showMessageBox({
    type: "warning",
    title: "截图快捷键未生效",
    message: `无法注册快捷键 ${key}`,
    detail: trusted
      ? "该快捷键可能已被其他应用占用。请关闭其它 Vessel / Electron 实例后重试，或在系统设置中更换冲突应用的快捷键。"
      : "macOS 需要辅助功能权限后，全局快捷键才能唤起端外截图。请在「系统设置 → 隐私与安全性 → 辅助功能」中允许 Vessel，然后完全退出并重新打开。",
    buttons: process.platform === "darwin" && !trusted ? ["打开辅助功能设置", "稍后"] : ["知道了"],
    cancelId: process.platform === "darwin" && !trusted ? 1 : 0
  })
  if (process.platform === "darwin" && !trusted && response === 0) {
    // Prompt the system trust dialog when possible, then open Settings.
    systemPreferences.isTrustedAccessibilityClient(true)
    await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
  }
}

/** Registers screenshot shortcut. */
export function registerScreenshotShortcut() {
  const keys = [process.platform === "darwin" ? "Control+X" : "F1"]
  const registered = new Set<string>()
  let warnedMissing = false

  /** Refreshes the current state. */
  const update = () => {
    for (const key of registered) globalShortcut.unregister(key)
    registered.clear()
    if (generalSettings().externalScreenshot === false) return
    if (globalShortcut.register("Alt+Shift+P", () => toggleFullESearchPins())) registered.add("Alt+Shift+P")
    const missing: string[] = []
    for (const key of keys) {
      if (globalShortcut.register(key, () => void startScreenshot())) registered.add(key)
      else {
        console.warn(`截图快捷键已被占用：${key}`)
        missing.push(key)
      }
    }
    if (missing.length && !warnedMissing) {
      warnedMissing = true
      void promptScreenshotShortcutHelp(missing[0]!)
    }
  }
  update()
  settingsEvents.on("changed", update)
  // User may grant Accessibility after first launch — re-bind when the app is re-activated.
  const onActivate = () => update()
  app.on("activate", onActivate)
  app.once("will-quit", () => {
    settingsEvents.off("changed", update)
    app.off("activate", onActivate)
    for (const key of registered) globalShortcut.unregister(key)
  })
}
