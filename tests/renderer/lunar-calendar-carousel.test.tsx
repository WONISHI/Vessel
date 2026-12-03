import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { DateCalendar } from "@/components/read-only-date-popover/components/date-calendar"
import { dateKey } from "@/pages/todos/calendar"
import { mockCalendarBrowser } from "./calendar-browser-mocks"

beforeEach(mockCalendarBrowser)
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it("navigates months and years across leap days and returns to today from the title", () => {
  render(<DateCalendar date={new Date(2024, 0, 31, 12)} />)
  fireEvent.click(screen.getByRole("button", { name: "下个月" }))
  expect(screen.getByRole("button", { name: "回到今天" }).textContent).toBe("2024年2月29日")
  fireEvent.click(screen.getByRole("button", { name: "下一年" }))
  expect(screen.getByRole("button", { name: "回到今天" }).textContent).toBe("2025年2月28日")
  fireEvent.click(screen.getByRole("button", { name: "上一年" }))
  expect(screen.getByRole("group", { name: "2024年2月" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "上个月" }))
  expect(screen.getByRole("group", { name: "2024年1月" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "上个月" }))
  expect(screen.getByRole("group", { name: "2023年12月" })).toBeTruthy()
  const carousel = screen.getByRole("region", { name: "切换日历月份" })
  expect(within(carousel).getAllByRole("group")).toHaveLength(1)
  expect(carousel.querySelector('[aria-hidden="true"]')?.hasAttribute("inert")).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "回到今天" }))
  expect(screen.getByRole("button", { name: new RegExp(`^${dateKey(new Date())} `) }).getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(screen.getByRole("button", { name: "下一年" }))
  fireEvent.click(screen.getByRole("button", { name: "今天" }))
  expect(screen.getByRole("button", { name: new RegExp(`^${dateKey(new Date())} `) }).getAttribute("aria-pressed")).toBe("true")
})

it.each([false, true])("runs the real carousel transition with reduced motion = %s", async reduced => {
  vi.mocked(window.matchMedia).mockImplementation(media => ({ matches: reduced && media.includes("prefers-reduced-motion"), media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }))
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200)
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
    return this.getAttribute("aria-roledescription") === "slide" ? Array.from(this.parentElement!.children).indexOf(this) * 400 : 0
  })
  render(<DateCalendar date={new Date(2024, 0, 31, 12)} />)
  fireEvent.click(screen.getByRole("button", { name: "下个月" }))
  const carousel = screen.getByRole("region", { name: "切换日历月份" })
  const track = carousel.querySelector<HTMLElement>('[aria-roledescription="slide"]')!.parentElement!
  const positions: number[] = []
  const observer = new MutationObserver(() => positions.push(Number(track.style.transform.match(/translate3d\(([-\d.]+)/)?.[1])))
  observer.observe(track, { attributes: true, attributeFilter: ["style"] })
  try {
    await waitFor(() => expect(track.style.transform).toBe("translate3d(-400px,0px,0px)"), { timeout: 2500 })
    expect(positions.some(value => value < 0 && value > -400)).toBe(!reduced)
    fireEvent.keyDown(screen.getByRole("button", { name: /^2024-02-15 / }), { key: "ArrowLeft" })
    expect(screen.getByRole("group", { name: "2024年1月" })).toBeTruthy()
  } finally { observer.disconnect() }
})
