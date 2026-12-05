import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useNavigate } from "react-router-dom"
import { afterEach, expect, it } from "vitest"
import { useDismissTransitOnNavigation } from "@/components/transit/route-dismiss"
import { addTransit, deleteTransit, useTransit } from "@/components/transit/state"

const created = new Set<string>()
afterEach(() => { cleanup(); created.forEach(deleteTransit); created.clear() })
function App() {
  useDismissTransitOnNavigation()
  const navigate = useNavigate()
  const { selected, items } = useTransit()
  items.forEach(item => created.add(item.id))
  return <>
    <button onClick={() => addTransit("route dismissal draft")}>打开中转站</button>
    <button onClick={() => navigate("/resources")}>其他页面</button>
    <button onClick={() => navigate("/resources?file=another.vue")}>切换文件</button>
    <output>{selected ? "面板打开" : "面板关闭"}</output>
    <span>条目：{items.length}</span>
  </>
}
it("closes transit on page and file navigation while preserving its saved entries", () => {
  render(<MemoryRouter initialEntries={["/browser"]}><App /></MemoryRouter>)
  fireEvent.click(screen.getByText("打开中转站"))
  expect(screen.getByText("面板打开")).toBeTruthy()
  fireEvent.click(screen.getByText("其他页面"))
  expect(screen.getByText("面板关闭")).toBeTruthy()
  expect(screen.getByText("条目：1")).toBeTruthy()
  fireEvent.click(screen.getByText("打开中转站"))
  expect(screen.getByText("面板打开")).toBeTruthy()
  fireEvent.click(screen.getByText("切换文件"))
  expect(screen.getByText("面板关闭")).toBeTruthy()
  expect(screen.getByText("条目：1")).toBeTruthy()
})
