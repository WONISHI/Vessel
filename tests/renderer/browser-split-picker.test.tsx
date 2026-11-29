import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { SplitTabPicker } from "@/pages/browser/components/browser-page/split-tab-picker"
import { newTab } from "@/pages/browser/components/index-shared"
afterEach(cleanup)

const tabs = [
  { ...newTab(), id: "a", title: "DeepSeek - 探索未至之境", url: "https://chat.deepseek.com/sign_in" },
  { ...newTab(), id: "b", title: "云服务器管理控制台", url: "https://ecs.console.aliyun.com/home" },
  { ...newTab(), id: "c" }
]

it("lists the other open tabs with title and host, and reports the chosen one", () => {
  const pick = vi.fn()
  render(<SplitTabPicker tabs={tabs} onPick={pick} onNew={vi.fn()} onClose={vi.fn()} />)
  const options = screen.getAllByRole("option")
  expect(options).toHaveLength(3)
  expect(screen.getByText("chat.deepseek.com")).toBeTruthy()
  expect(screen.getByText("ecs.console.aliyun.com")).toBeTruthy()
  fireEvent.click(screen.getByRole("option", { name: /DeepSeek/ }))
  expect(pick).toHaveBeenCalledWith("a")
})

it("offers a new blank tab and a close control so the user is never stuck on the picker", () => {
  const onNew = vi.fn(), onClose = vi.fn()
  render(<SplitTabPicker tabs={[]} onPick={vi.fn()} onNew={onNew} onClose={onClose} />)
  fireEvent.click(screen.getByRole("button", { name: "打开新标签页" }))
  fireEvent.click(screen.getByRole("button", { name: "关闭拆分视图" }))
  expect(onNew).toHaveBeenCalledOnce()
  expect(onClose).toHaveBeenCalledOnce()
})
