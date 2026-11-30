import { fireEvent } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { editor } from "monaco-editor"
import { installDataTitleTooltips } from "@/components/ui/data-title-tooltip"
import { installApiFindTooltips } from "@/pages/postman/components/find-tooltips"

let dispose: (() => void) | undefined
afterEach(() => { dispose?.(); document.body.replaceChildren(); vi.useRealTimers() })

it("shows find-button hints outside the clipped pane without intercepting search or clicks", () => {
  vi.useFakeTimers()
  dispose = installDataTitleTooltips()
  const root = document.createElement("div")
  root.style.overflow = "hidden"
  root.innerHTML = '<div class="find-widget"><button aria-label="下一个匹配项"><span>↓</span></button><input aria-label="查找" /></div><div class="view-lines">JSON</div>'
  document.body.append(root)
  let editorDisposed = () => {}
  installApiFindTooltips({ getDomNode: () => root, onDidDispose: (callback: () => void) => { editorDisposed = callback } } as unknown as editor.IStandaloneCodeEditor)
  const button = root.querySelector("button")!
  const builtInHover = vi.fn(), click = vi.fn(), inputHover = vi.fn(), codeHover = vi.fn()
  button.addEventListener("mouseover", builtInHover)
  button.addEventListener("click", click)
  root.querySelector("input")!.addEventListener("mouseover", inputHover)
  root.querySelector(".view-lines")!.addEventListener("mouseover", codeHover)
  fireEvent.pointerOver(button.firstElementChild!)
  fireEvent.mouseOver(button.firstElementChild!)
  vi.advanceTimersByTime(350)
  const tooltip = document.querySelector<HTMLElement>('[role="tooltip"]')!
  expect(tooltip.parentElement).toBe(document.body)
  expect(tooltip.hidden).toBe(false)
  expect(tooltip.textContent).toBe("下一个匹配项")
  expect(tooltip.dataset.side).toBe("bottom")
  expect(builtInHover).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(click).toHaveBeenCalledTimes(1)
  fireEvent.mouseOver(root.querySelector("input")!)
  fireEvent.mouseOver(root.querySelector(".view-lines")!)
  expect(inputHover).toHaveBeenCalledTimes(1)
  expect(codeHover).toHaveBeenCalledTimes(1)
  editorDisposed()
  fireEvent.mouseOver(button)
  expect(builtInHover).toHaveBeenCalledTimes(1)
})
