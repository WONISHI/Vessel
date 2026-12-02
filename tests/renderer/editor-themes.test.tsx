import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { editorThemes, resolveEditorTheme } from "@/features/editor-appearance/themes"
import { setEditorAppearance, useEditorAppearance } from "@/features/editor-appearance/state"
import { registerMonacoTheme } from "@/components/core/canvas/variants/code/theme"
import { githubMonacoTheme } from "@/features/editor-appearance/github-theme/monaco"
afterEach(() => { cleanup(); setEditorAppearance({}) })
it("uses the official Dimmed palette for the automatic dark variant", () => {
 const theme = githubMonacoTheme(true, "dimmed")
 expect(theme.colors["editor.background"]).toBe("#22272e")
 expect(theme.colors["editor.foreground"]).toBe("#adbac7")
 expect(theme.rules.find(rule => rule.token === "keyword")?.foreground).toBe("f47067")
 expect(editorThemes.find(theme => theme.value === "vessel-github-dimmed")?.label).toBe("GitHub Dark Dimmed")
})
it.each([
 [false, "#ffffff", "cf222e", "116329", "0a3069"],
 [true, "#0d1117", "ff7b72", "7ee787", "a5d6ff"]
] as const)("preserves official GitHub editor and syntax colors (dark=%s)", (dark, background, keyword, tag, string) => {
 const theme = githubMonacoTheme(dark)
 const foreground = (token: string) => theme.rules.find(rule => rule.token === token)?.foreground
 expect(theme.colors["editor.background"]).toBe(background)
 expect(foreground("keyword")).toBe(keyword)
 expect(foreground("tag")).toBe(tag)
 expect(foreground("attribute.value")).toBe(string)
 expect(foreground("string.key.json")).toBe(tag)
 expect(theme.colors["editorCursor.foreground"]).toBeTruthy()
})
it("resolves automatic colors and keeps an explicit palette independent of the interface", () => {
 expect(resolveEditorTheme("system", false)).toBe("light")
 expect(resolveEditorTheme(undefined, true)).toBe("vessel-dark")
 expect(resolveEditorTheme("vessel-github", false)).toBe("vessel-github-light")
 expect(resolveEditorTheme("vessel-github", true)).toBe("vessel-github-dimmed")
 for (const theme of editorThemes.filter(theme => theme.value !== "system" && theme.value !== "vessel-github")) {
  expect(resolveEditorTheme(theme.value, false)).toBe(theme.value)
  expect(resolveEditorTheme(theme.value, true)).toBe(theme.value)
 }
})
it("registers all custom palettes before use", () => {
 const defineTheme = vi.fn()
 registerMonacoTheme({ editor: { defineTheme } } as any)
 expect(defineTheme.mock.calls.map(([name]) => name)).toEqual(["vessel-dark", "vessel-github-light", "vessel-github-dark", "vessel-github-dimmed", "vessel-nord-light", "vessel-nord"])
})
it("updates mounted editors when only the selected theme changes", () => {
 function Editor() { return <span>{useEditorAppearance().theme}</span> }
 render(<Editor />)
 expect(screen.getByText("system")).toBeTruthy()
 act(() => setEditorAppearance({ editorTheme: "vessel-nord" }))
 expect(screen.getByText("vessel-nord")).toBeTruthy()
})
