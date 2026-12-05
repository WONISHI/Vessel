export type ShortcutItem = {
  label: string
  key: string
  scope: string
  mod?: boolean
  ctrl?: boolean
  shift?: boolean
}

export type ShortcutId =
  | "openResources"
  | "openDevtools"
  | "openTranslate"
  | "openBrowser"
  | "openWorkspace"
  | "openApi"
  | "openGit"
  | "command"
  | "selectWorkspace"
  | "findWorkspaceFiles"
  | "visitLink"
  | "reloadApp"
  | "toggleTheme"
  | "showControls"
  | "hideControls"
  | "find"
  | "scrollTop"
  | "scrollBottom"
  | "goToLine"
  | "sidebar"
  | "devtools"
  | "refreshBrowser"
  | "browserQuickControls"
  | "browserTabSearch"
  | "browserPreviousTab"
  | "browserNextTab"
  | "pageFullscreen"
  | "previousTab"
  | "nextTab"
  | "save"
  | "undo"
  | "redo"
  | "bold"
  | "italic"
  | "headings"
  | "strike"
  | "link"
  | "emoji"
  | "list"
  | "ordered-list"
  | "check"
  | "quote"
  | "line"
  | "code"
  | "inline-code"
  | "table"
  | "pinScreenshot"
  | "copyColor"

export interface KeyInput {
  key: string
  code?: string
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  meta?: boolean
  control?: boolean
  shift?: boolean
  alt?: boolean
  isComposing?: boolean
}
