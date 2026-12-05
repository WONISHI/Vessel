import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import StandaloneBrowser from "@/pages/browser/standalone-browser"
import { TransitButton } from "@/components/transit/button"
import { addTransit, deleteTransit, selectTransit, useTransit } from "@/components/transit/state"
import { mockCalendarBrowser } from "./calendar-browser-mocks"

vi.mock("@/components/layout/top-search", () => ({ TopSearch: () => <TransitButton /> }))
vi.mock("@/pages/browser/components/browser-page", () => ({ BrowserPage: () => <input aria-label="网页内容" defaultValue="保留网页" /> }))
vi.mock("@/pages/browser/components/browser-save-notifications", () => ({ BrowserSaveNotifications: () => null }))
vi.mock("@/pages/settings/appearance", () => ({ applyAppearance: vi.fn() }))
vi.mock("@/components/transit/panel", () => ({ TransitPanel: ({ standalone }: { standalone?: boolean }) => {
  const { items, selected } = useTransit()
  return selected ? <aside aria-label="中转预览" data-standalone={standalone}>{items.find(item => item.id === selected)?.content}<button onClick={() => selectTransit(null)}>关闭预览</button></aside> : null
} }))
beforeEach(() => {
  mockCalendarBrowser()
  vi.stubGlobal("electronAPI", { browserStandaloneReady: vi.fn(async () => {}), getSettings: vi.fn(async () => ({})) })
})
afterEach(() => { cleanup(); selectTransit(null); vi.unstubAllGlobals() })

it("opens a transit item in the detached browser without replacing its page", async () => {
  addTransit("独立窗口中转内容")
  selectTransit(null)
  const view = render(<StandaloneBrowser />)
  const page = await screen.findByLabelText("网页内容")
  expect(screen.queryByLabelText("中转预览")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "中转站" }))
  fireEvent.click(screen.getByRole("button", { name: "独立窗口中转内容" }))
  const preview = await screen.findByLabelText("中转预览")
  expect(preview.dataset.standalone).toBe("true")
  expect(preview.textContent).toContain("独立窗口中转内容")
  expect(screen.getByLabelText("网页内容")).toBe(page)
  fireEvent.click(screen.getByRole("button", { name: "关闭预览" }))
  expect(screen.queryByLabelText("中转预览")).toBeNull()
  view.unmount()
  act(() => {
    const items = JSON.parse(localStorage.getItem("vessel-transit-v1") || "[]") as { id: string }[]
    items.forEach(item => deleteTransit(item.id))
  })
})
