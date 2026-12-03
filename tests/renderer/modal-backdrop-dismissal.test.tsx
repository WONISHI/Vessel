import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { BrowserExternalDialog } from "@/pages/browser/components/browser-page/browser-external-dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView")

beforeEach(() => { vi.stubGlobal("PointerEvent", MouseEvent) })
afterEach(() => {
  cleanup(); vi.unstubAllGlobals()
  if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView)
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView")
})

// Radix installs the outside-pointer listener after mount, so test real outside interactions.
async function clickBackdrop(target: HTMLElement) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  fireEvent.pointerDown(target, { button: 0, pointerType: "mouse" })
  fireEvent.pointerUp(target, { button: 0, pointerType: "mouse" })
  fireEvent.click(target)
}

it.each([true, false])("keeps Dialog open after outside pointer/focus interaction (modal=%s) without suppressing callbacks", async modal => {
  const changed = vi.fn(), outside = vi.fn(), pointer = vi.fn()
  render(<><button>外部按钮</button><Dialog open modal={modal} onOpenChange={changed}>
    <DialogContent overlayClassName="test-dialog-backdrop" onInteractOutside={outside} onPointerDownOutside={pointer}>
      <DialogTitle>编辑信息</DialogTitle><DialogDescription>输入表单</DialogDescription><input aria-label="名称" defaultValue="保留的内容" />
    </DialogContent>
  </Dialog></>)
  await clickBackdrop(modal ? document.querySelector<HTMLElement>(".test-dialog-backdrop")! : screen.getByRole("button", { name: "外部按钮" }))
  if (!modal) fireEvent.focusIn(screen.getByRole("button", { name: "外部按钮" }))
  expect(outside).toHaveBeenCalled()
  expect(pointer).toHaveBeenCalledOnce()
  expect(changed).not.toHaveBeenCalled()
  expect((screen.getByRole("textbox", { name: "名称" }) as HTMLInputElement).value).toBe("保留的内容")
  fireEvent.click(screen.getByRole("button", { name: "Close" }))
  expect(changed).toHaveBeenCalledWith(false)
  changed.mockClear()
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  expect(changed).toHaveBeenCalledWith(false)
})

it.each([true, false])("protects confirmation backdrops while allowing cancel (activity-accessible=%s)", async activityBarAccessible => {
  const changed = vi.fn(), confirm = vi.fn()
  render(<ConfirmDialog open activityBarAccessible={activityBarAccessible} onOpenChange={changed} title="确认操作" description="内容" confirmText="确认" onConfirm={confirm} />)
  await clickBackdrop(document.querySelector<HTMLElement>(activityBarAccessible ? "[data-confirm-overlay]" : ".fixed.inset-0")!)
  expect(changed).not.toHaveBeenCalled()
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "取消" }))
  expect(changed).toHaveBeenCalledWith(false)
})

it("keeps the external-browser confirmation until cancel or an explicit successful open", async () => {
  const changed = vi.fn(), openExternal = vi.fn(async () => {})
  vi.stubGlobal("electronAPI", { openExternal })
  render(<BrowserExternalDialog open onOpenChange={changed} url="https://example.com/" />)
  await clickBackdrop(document.querySelector<HTMLElement>("[data-confirm-overlay]")!)
  expect(changed).not.toHaveBeenCalled()
  expect(openExternal).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "打开" }))
  await waitFor(() => expect(changed).toHaveBeenCalledWith(false))
  expect(openExternal).toHaveBeenCalledWith("https://example.com/")
})

it.each(["left", "right", "top", "bottom"] as const)("keeps a masked %s Sheet open and allows its close button", async side => {
  const changed = vi.fn(), outside = vi.fn()
  render(<Sheet open onOpenChange={changed}><SheetContent side={side} onInteractOutside={outside}><SheetTitle>抽屉</SheetTitle><SheetDescription>内容</SheetDescription></SheetContent></Sheet>)
  await clickBackdrop(document.querySelector<HTMLElement>(".fixed.inset-0")!)
  expect(outside).toHaveBeenCalledOnce()
  expect(changed).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "关闭面板" }))
  expect(changed).toHaveBeenCalledWith(false)
})

it("preserves outside dismissal for an unmasked, non-modal Sheet", async () => {
  const changed = vi.fn()
  render(<><button>页面内容</button><Sheet open modal={false} onOpenChange={changed}><SheetContent showOverlay={false}><SheetTitle>无蒙层面板</SheetTitle><SheetDescription>内容</SheetDescription></SheetContent></Sheet></>)
  await clickBackdrop(screen.getByRole("button", { name: "页面内容" }))
  expect(changed).toHaveBeenCalledWith(false)
})

it("allows a Select portal inside a protected dialog to select an option", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() })
  const changed = vi.fn(), selected = vi.fn()
  render(<Dialog open modal={false} onOpenChange={changed}><DialogContent>
    <DialogTitle>设置</DialogTitle><DialogDescription>选择选项</DialogDescription>
    <Select onValueChange={selected}><SelectTrigger aria-label="选项"><SelectValue placeholder="请选择" /></SelectTrigger><SelectContent><SelectItem value="one">选项一</SelectItem></SelectContent></Select>
  </DialogContent></Dialog>)
  fireEvent.click(screen.getByRole("combobox"))
  fireEvent.click(await screen.findByRole("option", { name: "选项一" }))
  expect(selected).toHaveBeenCalledWith("one")
  expect(changed).not.toHaveBeenCalled()
})
