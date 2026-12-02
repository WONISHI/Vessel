import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { PicsumGenerator } from "@/components/image-toolbox/components/picsum-generator"
vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: ({ children }: any) => <div>{children}</div> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const image = { name: "sample.jpg", src: "data:image/jpeg;base64,/9j/" }

it("generates a batch despite individual failures and exports only successful images", async () => {
  const generate = vi.fn().mockResolvedValueOnce(image).mockRejectedValueOnce(new Error("服务不可用"))
  const exportImages = vi.fn().mockResolvedValue("/exports/picsum-test")
  const onUse = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("electronAPI", { generatePicsumImage: generate, exportPicsumImages: exportImages })
  render(<PicsumGenerator onUse={onUse} />)
  fireEvent.change(screen.getByLabelText("生成数量"), { target: { value: "2" } })
  fireEvent.click(screen.getByRole("button", { name: "生成图片" }))
  await screen.findByText("1 / 2 张已生成")
  expect(screen.getByText("服务不可用")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "批量导出" }))
  await waitFor(() => expect(exportImages).toHaveBeenCalledWith([{ ...image, name: "001-sample.jpg" }]))
  fireEvent.click(screen.getByRole("button", { name: "导入编辑器" }))
  await waitFor(() => expect(onUse).toHaveBeenCalledOnce())
  expect(onUse.mock.calls[0][0].type).toBe("image/jpeg")
})

it("imports and expands JSON configuration before submitting each generation request", async () => {
  const generate = vi.fn().mockResolvedValue(image)
  vi.stubGlobal("electronAPI", { generatePicsumImage: generate })
  render(<PicsumGenerator onUse={vi.fn()} />)
  const file = new File([""], "batch.json", { type: "application/json" })
  Object.defineProperty(file, "text", { value: async () => JSON.stringify({ images: [{ width: 200, height: 300, seed: "sample", count: 2 }, { width: 400, height: 400, id: "237", format: "webp" }] }) })
  fireEvent.change(screen.getByLabelText("导入图片生成配置"), { target: { files: [file] } })
  await screen.findByText("batch.json · 3 张图片")
  fireEvent.click(screen.getByRole("button", { name: "按配置批量生成" }))
  await screen.findByText("3 / 3 张已生成")
  expect(generate.mock.calls.map(([spec]) => [spec.width, spec.seed, spec.id])).toEqual([[200, "sample-1", undefined], [200, "sample-2", undefined], [400, undefined, "237"]])
})

it("stops scheduling the rest of a batch when cancelled and ignores late responses", async () => {
  const resolvers: ((image: any) => void)[] = []
  const generate = vi.fn(() => new Promise(resolve => resolvers.push(resolve)))
  vi.stubGlobal("electronAPI", { generatePicsumImage: generate })
  render(<PicsumGenerator onUse={vi.fn()} />)
  fireEvent.change(screen.getByLabelText("生成数量"), { target: { value: "8" } })
  fireEvent.click(screen.getByRole("button", { name: "生成图片" }))
  await waitFor(() => expect(generate).toHaveBeenCalledTimes(3))
  fireEvent.click(screen.getByRole("button", { name: "停止生成" }))
  resolvers.forEach(resolve => resolve(image))
  await waitFor(() => expect(screen.getAllByText("已取消")).toHaveLength(8))
  expect(generate).toHaveBeenCalledTimes(3)
  expect(screen.queryByAltText("生成图片 1")).toBeNull()
})
