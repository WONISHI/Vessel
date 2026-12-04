import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Link, MemoryRouter, Route, Routes } from "react-router-dom"
import { ColorTool } from "@/pages/debug/color"
import { updateColorDraft } from "@/pages/debug/color/draft"

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
})
afterEach(() => {
  cleanup()
  updateColorDraft({ rgba: [22, 163, 74, 100], draft: "", rgbaDraft: "", error: "" })
  vi.unstubAllGlobals()
})
function routeFixture() {
  return render(<MemoryRouter initialEntries={["/color"]}>
    <nav><Link to="/other">其他页面</Link><Link to="/color">返回颜色工具</Link></nav>
    <Routes><Route path="/color" element={<ColorTool />} /><Route path="/other" element={<p>其他路由内容</p>} /></Routes>
  </MemoryRouter>)
}
function navigateAwayAndBack() {
  fireEvent.click(screen.getByRole("link", { name: "其他页面" }))
  expect(screen.queryByLabelText("HEX")).toBeNull()
  fireEvent.click(screen.getByRole("link", { name: "返回颜色工具" }))
}

it("restores converted colors and slider changes after the route component is unmounted", () => {
  routeFixture()
  const input = screen.getByLabelText("RGBA")
  fireEvent.change(input, { target: { value: "rgba(29, 33, 41, 0.42)" } })
  fireEvent.keyDown(input, { key: "Enter" })
  fireEvent.keyDown(screen.getByRole("slider", { name: "R" }), { key: "ArrowRight" })
  fireEvent.keyDown(screen.getByRole("slider", { name: "A" }), { key: "ArrowLeft" })
  expect(screen.getByRole("slider", { name: "R" }).getAttribute("aria-valuenow")).toBe("30")
  navigateAwayAndBack()
  expect((screen.getByLabelText("HEX") as HTMLInputElement).value).toBe("#1E2129")
  expect((screen.getByLabelText("RGBA") as HTMLInputElement).value).toBe("rgba(30, 33, 41, 0.41)")
  expect(screen.getByRole("slider", { name: "A" }).getAttribute("aria-valuenow")).toBe("41")
})

it("keeps invalid input and its error without overwriting the last valid preview", () => {
  routeFixture()
  fireEvent.click(screen.getByRole("button", { name: "颜色 #2563EB" }))
  fireEvent.change(screen.getByLabelText("HEX"), { target: { value: "#12" } })
  const rgba = screen.getByLabelText("RGBA")
  fireEvent.change(rgba, { target: { value: "#1D2129" } })
  fireEvent.blur(rgba)
  navigateAwayAndBack()
  expect((screen.getByLabelText("HEX") as HTMLInputElement).value).toBe("#12")
  expect((screen.getByLabelText("RGBA") as HTMLInputElement).value).toBe("#1D2129")
  expect(screen.getByRole("alert").textContent).toContain("请输入有效 RGB 或 RGBA")
  expect(screen.getByDisplayValue("rgb(37, 99, 235)")).toBeTruthy()
})

it("retains an uncommitted draft when a tool overlay is closed and recreated", () => {
  const first = render(<ColorTool />)
  fireEvent.change(screen.getByLabelText("RGBA"), { target: { value: "rgba(12," } })
  act(() => first.unmount())
  render(<ColorTool />)
  expect((screen.getByLabelText("RGBA") as HTMLInputElement).value).toBe("rgba(12,")
  expect(screen.queryByRole("alert")).toBeNull()
})
