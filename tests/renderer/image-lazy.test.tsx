import { afterEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Image } from "@/components/ui/image"
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it("loads an explicitly eager preview even when visibility observation never fires", async () => {
  const observe = vi.fn()
  vi.stubGlobal("IntersectionObserver", class { observe = observe; disconnect = vi.fn() })
  const loadSource = vi.fn(async () => "data:image/png;base64,test")
  render(<Image loading="eager" loadSource={loadSource} alt="当前中转图片" />)
  await act(async () => {})
  expect(loadSource).toHaveBeenCalledTimes(1)
  expect(observe).not.toHaveBeenCalled()
  fireEvent.load(screen.getByRole("img", { name: "当前中转图片" }))
  expect(screen.queryByRole("img", { name: "图片占位图" })).toBeNull()
  expect(screen.queryByRole("img", { name: "正在加载图片" })).toBeNull()
})
it("defers attachment IO until visible and shows loading, success and error art", async () => {
  let intersect: IntersectionObserverCallback = () => {}
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = callback
      }
      observe = vi.fn()
      disconnect = vi.fn()
    }
  )
  const loadSource = vi.fn().mockResolvedValue("data:image/png;base64,test")
  const { rerender } = render(
    <Image
      sourceKey="a"
      loadSource={loadSource}
      alt="附件"
    />
  )
  expect(screen.getByRole("img", { name: "图片占位图" })).toBeTruthy()
  expect(loadSource).not.toHaveBeenCalled()
  await act(async () => {
    intersect([{ isIntersecting: true }] as IntersectionObserverEntry[], {} as IntersectionObserver)
  })
  expect(loadSource).toHaveBeenCalledTimes(1)
  expect(screen.getByRole("img", { name: "正在加载图片" })).toBeTruthy()
  fireEvent.load(screen.getByRole("img", { name: "附件" }))
  expect(screen.queryByRole("img", { name: "正在加载图片" })).toBeNull()
  rerender(
    <Image
      sourceKey="b"
      loadSource={async () => {
        throw Error("missing")
      }}
    />
  )
  expect(screen.getByRole("img", { name: "图片占位图" })).toBeTruthy()
  await act(async () => {
    intersect([{ isIntersecting: true }] as IntersectionObserverEntry[], {} as IntersectionObserver)
  })
  expect(screen.getByRole("img", { name: "图片不存在或无法读取" })).toBeTruthy()
})
