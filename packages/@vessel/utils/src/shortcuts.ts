import type { KeyInput, ShortcutId } from "@vessel/type"

export { type KeyInput, type ShortcutId } from "@vessel/type"

/** One registry for shortcut handlers and the settings reference. Editor-native keys are scoped explicitly. */
export const shortcuts = {
  selectWorkspace: { label: "选择工作区", key: "e", mod: true, shift: true, scope: "全局" },
  findWorkspaceFiles: { label: "查找工作区文件", key: "f", mod: true, shift: true, scope: "全局" },
  visitLink: { label: "访问链接", key: "k", mod: true, scope: "全局" },
  reloadApp: { label: "刷新页面", key: "r", mod: true, shift: true, scope: "全局" },
  toggleTheme: { label: "切换主题", key: "j", mod: true, shift: true, scope: "全局" },
  showControls: { label: "显示控制按钮", key: "y", mod: true, shift: true, scope: "全局" },
  hideControls: { label: "关闭控制按钮", key: "u", mod: true, shift: true, scope: "全局" },
  openBrowser: { label: "跳转到浏览器", key: "b", ctrl: true, shift: true, scope: "全局" },
  openWorkspace: { label: "跳转到工作区", key: "d", ctrl: true, shift: true, scope: "全局，恢复上次选中的文档标签；没有文档时打开工作台" },
  openApi: { label: "跳转到 API 调试", key: "k", ctrl: true, shift: true, scope: "全局" },
  openGit: { label: "跳转到 Git", key: "h", ctrl: true, shift: true, scope: "全局" },
  openResources: { label: "跳转到项目资源库", key: "o", ctrl: true, shift: true, scope: "全局" },
  openDevtools: { label: "跳转到开发工具", key: "t", ctrl: true, shift: true, scope: "全局" },
  openTranslate: { label: "打开翻译", key: "g", ctrl: true, shift: true, scope: "全局" },
  command: { label: "命令菜单", key: "p", mod: true, scope: "全局" },
  find: { label: "页面 / 文档查找", key: "f", mod: true, scope: "浏览器、编辑器" },
  scrollTop: { label: "返回顶部", key: "a", ctrl: true, shift: true, scope: "悬停 / 聚焦的滚动区域" },
  scrollBottom: { label: "返回底部", key: "z", ctrl: true, shift: true, scope: "悬停 / 聚焦的滚动区域" },
  goToLine: { label: "跳转到行", key: "g", mod: true, scope: "代码编辑器" },
  sidebar: { label: "切换侧边栏", key: "b", mod: true, scope: "工作区" },
  devtools: { label: "切换网页开发者工具", key: "F12", scope: "浏览器" },
  refreshBrowser: { label: "刷新当前网页", key: "F5", scope: "浏览器" },
  browserQuickControls: { label: "浏览器快捷操作", key: " ", ctrl: true, scope: "浏览器搜索栏收起或全屏时" },
  browserTabSearch: { label: "聚焦浏览器标签搜索", key: " ", shift: true, scope: "浏览器（非输入区域）" },
  browserPreviousTab: { label: "上一个浏览器标签页", key: "ArrowLeft", mod: true, scope: "浏览器" },
  browserNextTab: { label: "下一个浏览器标签页", key: "ArrowRight", mod: true, scope: "浏览器" },
  pageFullscreen: { label: "切换页面全屏", key: "F11", ctrl: true, scope: "工作区、浏览器" },
  previousTab: { label: "上一个文档标签", key: "l", ctrl: true, scope: "工作区、项目资源库" },
  nextTab: { label: "下一个文档标签", key: "r", ctrl: true, scope: "工作区、项目资源库" },
  save: { label: "保存", key: "s", mod: true, scope: "编辑器" },
  undo: { label: "撤销", key: "z", mod: true, scope: "编辑器、截图" },
  redo: { label: "重做", key: "y", mod: true, scope: "编辑器" },
  bold: { label: "加粗", key: "b", mod: true, scope: "Markdown 编辑器" },
  italic: { label: "斜体", key: "i", mod: true, scope: "Markdown 编辑器" },
  headings: { label: "标题", key: "h", mod: true, shift: false, scope: "Markdown 编辑器" },
  strike: { label: "删除线", key: "d", mod: true, shift: false, scope: "Markdown 编辑器" },
  link: { label: "插入链接", key: "k", mod: true, shift: false, scope: "Markdown 编辑器" },
  emoji: { label: "表情", key: "e", mod: true, shift: false, scope: "Markdown 编辑器" },
  list: { label: "无序列表", key: "l", mod: true, shift: false, scope: "Markdown 编辑器" },
  "ordered-list": { label: "有序列表", key: "o", mod: true, shift: false, scope: "Markdown 编辑器" },
  check: { label: "任务列表", key: "j", mod: true, shift: false, scope: "Markdown 编辑器" },
  quote: { label: "引用", key: ";", mod: true, shift: false, scope: "Markdown 编辑器" },
  line: { label: "分隔线", key: "h", mod: true, shift: true, scope: "Markdown 编辑器" },
  code: { label: "代码块", key: "u", mod: true, shift: false, scope: "Markdown 编辑器" },
  "inline-code": { label: "行内代码", key: "g", mod: true, shift: false, scope: "Markdown 编辑器" },
  table: { label: "表格", key: "m", mod: true, scope: "Markdown 编辑器" },
  pinScreenshot: { label: "截图钉到桌面", key: "F3", scope: "截图" },
  copyColor: { label: "复制色值", key: "c", scope: "截图取色" }
} satisfies Record<ShortcutId, { label: string; key: string; scope: string; mod?: boolean; ctrl?: boolean; shift?: boolean }>

/** Performs the matches shortcut operation. */
export function matchesShortcut(event: KeyInput, id: ShortcutId) {
  const item: { key: string; mod?: boolean; ctrl?: boolean; shift?: boolean } = shortcuts[id]
  const ctrl = !!(event.ctrlKey || event.control),
    meta = !!(event.metaKey || event.meta)
  const key = item.key === " " && event.code === "Space" ? " " : event.key
  return !event.isComposing && !(event.altKey || event.alt) && !!(event.shiftKey || event.shift) === !!item.shift && key.toLowerCase() === item.key.toLowerCase() && (item.mod ? ctrl || meta : item.ctrl ? ctrl && !meta : !ctrl && !meta)
}

/** Performs the shortcut label operation. */
export function shortcutLabel(id: ShortcutId, mac: boolean) {
  const item: { key: string; mod?: boolean; ctrl?: boolean; shift?: boolean } = shortcuts[id]
  const key = item.key === " " ? "空格" : item.key === "ArrowLeft" ? "←" : item.key === "ArrowRight" ? "→" : item.key.toUpperCase()
  return [item.mod ? (mac ? "⌘" : "Ctrl") : item.ctrl ? "Ctrl" : "", item.shift ? "Shift" : "", key].filter(Boolean).join(" + ")
}

export const screenshotShortcut = { label: "端外截图", scope: "全局", mac: "Control+X", windows: "F1" }
export const clipboardShortcut = { label: "打开剪贴板历史", scope: "系统全局", mac: "Control + V", windows: "Ctrl + Shift + V" }

/** Performs the markdown hotkey operation. */
export function markdownHotkey(id: ShortcutId) {
  const item: { key: string; mod?: boolean; shift?: boolean } = shortcuts[id]
  return `${item.shift ? "⇧" : ""}${item.mod ? "⌘" : ""}${item.key.toUpperCase()}`
}

/** Commands available both in the app shell and focused browser guests. */
export const commandShortcutIds = ["command", "openResources", "openDevtools", "openBrowser", "openWorkspace", "openApi", "openGit", "openTranslate", "selectWorkspace", "findWorkspaceFiles", "visitLink", "reloadApp", "toggleTheme", "showControls", "hideControls"] as const

export const windowSwitchShortcut = { label: "切换 Vessel 窗口", scope: "应用内", mac: "⌘ + E", windows: "Alt + E" }

export const windowCycleShortcut = { label: "切换到下一个 Vessel 窗口", scope: "应用内", mac: "⌘ + T", windows: "Alt + T" }
