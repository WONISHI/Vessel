import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useExternalContent } from "@/components/workspace/hooks/file-changes"
import { documentSession } from "@/components/core/canvas/session/document-session"
afterEach(cleanup)
it("refreshes after a suspended watcher resumes without overwriting recoverable drafts", async () => {
  vi.useFakeTimers()
  const path = "/repo/file.ts", apply = vi.fn(), readContent = vi.fn().mockResolvedValue("changed while hidden")
  Object.assign(window, { electronAPI: { readContent } })
  try {
    renderHook(() => useExternalContent(path, "old", apply))
    const resume = () => window.dispatchEvent(new CustomEvent("vessel:workspace-watch-resumed", { detail: "/repo" }))
    act(resume)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(apply).toHaveBeenCalledWith("changed while hidden")
    documentSession(path).draft = "recoverable unsaved text"
    act(resume)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(readContent).toHaveBeenCalledOnce()
  } finally { delete documentSession(path).draft; vi.useRealTimers() }
})
const change = () => window.dispatchEvent(new CustomEvent("vessel:files-changed", { detail: [{ path: "/note.md", type: "update" }] }))
it("updates external content but does not reload a self-save", async () => {
  const apply = vi.fn()
  Object.assign(window, { electronAPI: { readContent: vi.fn().mockResolvedValue("same") } })
  renderHook(() => useExternalContent("/note.md", "same", apply))
  await act(async () => {
    change()
  })
  await waitFor(() => expect(window.electronAPI.readContent).toHaveBeenCalledOnce())
  expect(apply).not.toHaveBeenCalled()
  vi.mocked(window.electronAPI.readContent).mockResolvedValue("external")
  act(() => { change(); change(); change() })
  await waitFor(() => expect(apply).toHaveBeenCalledWith("external"))
  expect(window.electronAPI.readContent).toHaveBeenCalledTimes(2)
})
it("does not overwrite edits made while an external read is pending", async () => {
  const apply = vi.fn()
  let resolve!: (value: string) => void
  Object.assign(window, {
    electronAPI: {
      readContent: vi.fn(
        () =>
          new Promise<string>((done) => {
            resolve = done
          })
      )
    }
  })
  const hook = renderHook(({ content }) => useExternalContent("/note.md", content, apply), { initialProps: { content: "old" } })
  act(change)
  await waitFor(() => expect(window.electronAPI.readContent).toHaveBeenCalledOnce())
  hook.rerender({ content: "new local edit" })
  await act(async () => {
    resolve("external")
  })
  expect(apply).not.toHaveBeenCalled()
})
