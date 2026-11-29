import type { ITerminalOptions, Terminal } from "@xterm/xterm"

export const LIGHT_TERMINAL_THEME = { background: "#faf9f7", foreground: "#292524", cursor: "#15803d", selectionBackground: "#bbf7d0" }
export const DARK_TERMINAL_THEME = { background: "#22272E", foreground: "#cdd9e5", cursor: "#4ade80", selectionBackground: "#34704c" }

/** Options shared by every xterm instance so all terminals in the app look alike. */
export const TERMINAL_OPTIONS: ITerminalOptions = { cursorBlink: true, fontSize: 12, fontFamily: "Menlo, Consolas, monospace", scrollback: 5000 }

const currentTheme = () => (document.documentElement.classList.contains("dark") ? DARK_TERMINAL_THEME : LIGHT_TERMINAL_THEME)

/** Applies the app theme to the terminal now and whenever it changes; returns a disposer. `onChange` receives the active background so containers can match the canvas. */
export function followAppTheme(terminal: Terminal, onChange?: (background: string) => void): () => void {
  const update = () => {
    const theme = currentTheme()
    terminal.options.theme = theme
    onChange?.(theme.background)
  }
  update()
  const observer = new MutationObserver(update)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}
