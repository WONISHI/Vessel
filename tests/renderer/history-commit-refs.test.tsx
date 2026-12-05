import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { HistoryCommitRefs } from "@/pages/git/components/history-commit-refs"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("prioritizes the checked-out branch, deduplicates refs and opens all full names without selecting the row", () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const select = vi.fn(), key = vi.fn()
  render(<div onClick={select} onKeyDown={key}>
    <HistoryCommitRefs refs={["origin/master", "master", "HEAD -> master", "tag: release", "rescue"]} currentBranch="master" />
  </div>)
  const trigger = screen.getByRole("button", { name: "查看此提交的 4 个分支或标签" })
  expect(trigger.textContent).toBe("master+3")
  expect(screen.queryByText("origin/master")).toBeNull()
  fireEvent.keyDown(trigger, { key: "Enter" })
  fireEvent.click(trigger)
  const popup = screen.getByRole("dialog", { name: "此提交的完整分支和标签" })
  for (const name of ["master", "origin/master", "release", "rescue"]) expect(within(popup).getByText(name)).toBeTruthy()
  expect(within(popup).getAllByRole("listitem")).toHaveLength(4)
  expect(within(popup).getByText("当前检出")).toBeTruthy()
  fireEvent.click(within(popup).getByText("origin/master"))
  expect(select).not.toHaveBeenCalled()
  expect(key).not.toHaveBeenCalled()
  expect(popup.querySelector("[data-radix-scroll-area-viewport]")).toBeTruthy()
})

it("exposes the full name of a long ref and does not confuse a tag with a same-name branch", () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const name = "feature/very-long-branch-name-that-must-still-be-readable"
  render(<HistoryCommitRefs refs={[name, `tag: ${name}`]} currentBranch="main" />)
  fireEvent.click(screen.getByRole("button", { name: "查看此提交的 2 个分支或标签" }))
  const popup = screen.getByRole("dialog", { name: "此提交的完整分支和标签" })
  expect(within(popup).getAllByText(name)).toHaveLength(2)
  expect(within(popup).getAllByText(name).every(node => node.classList.contains("break-all"))).toBe(true)
})

it("keeps a detached HEAD separate and avoids duplicate names for the active branch", () => {
  const view = render(<HistoryCommitRefs refs={["HEAD"]} currentBranch="" />)
  expect(view.container.childElementCount).toBe(0)
  view.rerender(<HistoryCommitRefs refs={["master", "HEAD -> master"]} currentBranch="master" />)
  expect(screen.getByRole("button", { name: "查看此提交的 1 个分支或标签" }).textContent).toBe("master")
})
