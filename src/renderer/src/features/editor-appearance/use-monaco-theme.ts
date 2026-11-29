import { useDarkAppearance } from "@/hooks/use-dark-appearance"
import { useEditorAppearance } from "./state"
import { resolveEditorTheme } from "./themes"
export function useMonacoTheme() {
  return resolveEditorTheme(useEditorAppearance().theme, useDarkAppearance())
}

const LIGHT_EDITOR_THEMES = new Set(["light", "vessel-github-light", "vessel-nord-light"])

/** Theme for editors embedded in tool pages: a light editor theme must not leave a white block inside a dark interface. */
export function useToolMonacoTheme() {
  const theme = useMonacoTheme()
  return useDarkAppearance() && LIGHT_EDITOR_THEMES.has(theme) ? "vessel-dark" : theme
}
