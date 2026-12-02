import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { refreshGitDecorations, useGitDecoration } from "@/features/git-decorations"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it("updates only changed resource rows and propagated folders, leaving other projects alone", async () => {
  const root = "/decoration-performance"
  let entries = [{ path: `${root}/a.ts`, code: "M" }, { path: `${root}/b.ts`, code: "A" }]
  vi.stubGlobal("electronAPI", { getGitDecorations: vi.fn(async () => ({ entries })) })
  await refreshGitDecorations(root)
  const renderA = vi.fn(), renderB = vi.fn(), renderOther = vi.fn()
  const a = renderHook(() => { renderA(); return useGitDecoration(root, `${root}/a.ts`, false) })
  const b = renderHook(() => { renderB(); return useGitDecoration(root, `${root}/b.ts`, false) })
  renderHook(() => { renderOther(); return useGitDecoration("/other-performance", "/other-performance/a.ts", false) })
  const folder = renderHook(() => useGitDecoration(root, root, true))
  renderA.mockClear(); renderB.mockClear(); renderOther.mockClear()
  entries = [{ path: `${root}/a.ts`, code: "U" }, { path: `${root}/b.ts`, code: "A" }]
  await act(async () => { await refreshGitDecorations(root) })
  expect(a.result.current).toBe("U")
  expect(b.result.current).toBe("A")
  expect(folder.result.current).toBe("U")
  expect(renderA).toHaveBeenCalledOnce()
  expect(renderB).not.toHaveBeenCalled()
  expect(renderOther).not.toHaveBeenCalled()
})
