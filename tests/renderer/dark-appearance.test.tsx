import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react"
import { useLayoutEffect } from "react"
import { afterEach, expect, it } from "vitest"
import { useDarkAppearance } from "@/hooks/use-dark-appearance"
import { useMonacoTheme } from "@/features/editor-appearance/use-monaco-theme"
import { setEditorAppearance } from "@/features/editor-appearance/state"

afterEach(() => {
  cleanup()
  document.documentElement.classList.remove("dark")
  setEditorAppearance({})
})
it("uses GitHub Dimmed when dark appearance changes before the editor subscribes", async () => {
  setEditorAppearance({ editorTheme: "vessel-github" })
  function Editor() {
    const theme = useMonacoTheme()
    useLayoutEffect(() => { document.documentElement.classList.add("dark") }, [])
    return <output>{theme}</output>
  }
  render(<Editor />)
  await waitFor(() => expect(screen.getByText("vessel-github-dimmed")).toBeTruthy())
})
it("updates embedded editor appearance when the application's theme changes", async () => {
  document.documentElement.classList.remove("dark")
  const { result } = renderHook(() => useDarkAppearance())
  expect(result.current).toBe(false)
  act(() => document.documentElement.classList.add("dark"))
  await waitFor(() => expect(result.current).toBe(true))
  act(() => document.documentElement.classList.remove("dark"))
  await waitFor(() => expect(result.current).toBe(false))
})

it("switches the mounted GitHub editor back and forth without changing its selected theme", async () => {
  setEditorAppearance({ editorTheme: "vessel-github" })
  const { result } = renderHook(() => useMonacoTheme())
  expect(result.current).toBe("vessel-github-light")
  act(() => document.documentElement.classList.add("dark"))
  await waitFor(() => expect(result.current).toBe("vessel-github-dimmed"))
  act(() => document.documentElement.classList.remove("dark"))
  await waitFor(() => expect(result.current).toBe("vessel-github-light"))
})
