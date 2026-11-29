import { renderHook } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ dark: false, theme: "system" as string }))
vi.mock("@/hooks/use-dark-appearance", () => ({ useDarkAppearance: () => state.dark }))
vi.mock("@/features/editor-appearance/state", () => ({ useEditorAppearance: () => ({ theme: state.theme }) }))
import { useToolMonacoTheme } from "@/features/editor-appearance/use-monaco-theme"

beforeEach(() => { state.dark = false; state.theme = "system" })

it("swaps a light editor theme for the dark one inside a dark interface, but respects every other choice", () => {
  state.dark = true
  for (const light of ["light", "vessel-github-light", "vessel-nord-light"]) {
    state.theme = light
    expect(renderHook(() => useToolMonacoTheme()).result.current).toBe("vessel-dark")
  }
  for (const keep of ["system", "vessel-dark", "vs-dark", "vessel-nord", "hc-black"]) {
    state.theme = keep
    expect(renderHook(() => useToolMonacoTheme()).result.current).toBe(keep === "system" ? "vessel-dark" : keep)
  }
})

it("keeps the chosen light theme when the interface is light", () => {
  state.theme = "light"
  expect(renderHook(() => useToolMonacoTheme()).result.current).toBe("light")
})
