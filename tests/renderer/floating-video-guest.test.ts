import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { floatingVideoGuest } from "@/pages/browser/components/browser-page/floating-video-guest"

const destroy = vi.fn()
const options = vi.fn()
let plyrFails = false
const assets = { css: ".plyr{}", sprite: "<svg></svg>" }

beforeEach(() => {
  document.body.innerHTML = '<div id="host"><video src="movie.mp4"></video></div>'
  const video = document.querySelector("video")!
  Object.defineProperty(video, "currentTime", { value: 83, writable: true, configurable: true })
  Object.defineProperty(video, "paused", { value: false, configurable: true })
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
  HTMLMediaElement.prototype.pause = vi.fn()
  HTMLElement.prototype.showPopover = vi.fn()
  vi.stubGlobal("CSSStyleSheet", class { replaceSync = vi.fn() })
  ;(window as unknown as { Plyr: unknown }).Plyr = class { constructor(_: unknown, config: unknown) { if (plyrFails) throw new Error("boom"); options(config) } destroy = destroy }
  plyrFails = false
})
afterEach(() => { document.getElementById("vessel-floating-video")?.remove(); destroy.mockReset(); options.mockReset(); vi.unstubAllGlobals(); delete (window as unknown as { Plyr?: unknown }).Plyr; delete (window as unknown as { __vesselVideoIds?: unknown }).__vesselVideoIds })

const open = () => {
  const [{ id }] = floatingVideoGuest("list") as { id: number }[]
  floatingVideoGuest("open", id, assets)
  return document.getElementById("vessel-floating-video")!
}

it("shows the video in a Plyr-driven popup with speed choices, and screenshot / picture-in-picture / close in the header", () => {
  const popup = open()
  const video = popup.shadowRoot!.querySelector("video")!
  expect(video).toBeTruthy()
  const config = options.mock.calls[0][0] as { controls: string[]; speed: { options: number[] } }
  expect(config.controls).toEqual(expect.arrayContaining(["play", "progress", "settings", "pip", "fullscreen", "fast-forward"]))
  expect(config.speed.options).toEqual(expect.arrayContaining([0.5, 1, 2, 6]))
  const labels = [...popup.shadowRoot!.querySelectorAll("header button")].map((button) => button.getAttribute("aria-label"))
  expect(labels).toEqual(expect.arrayContaining(["截取当前画面", "关闭悬浮视频"]))
  expect(popup.shadowRoot!.querySelector<HTMLSelectElement>("select")!.hidden).toBe(true)
})

it("puts the original element back and keeps position and playback when the popup closes", () => {
  const popup = open()
  popup.shadowRoot!.querySelector<HTMLButtonElement>("button[data-role=close]")!.click()
  const video = document.querySelector("#host > video") as HTMLVideoElement
  expect(video).toBeTruthy()
  expect(document.getElementById("vessel-floating-video")).toBeNull()
  expect(destroy).toHaveBeenCalledWith(undefined, true)
  expect(video.currentTime).toBe(83)
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
})

it("closes through the dedicated command and falls back to native controls if the player cannot start", () => {
  plyrFails = true
  open()
  const video = document.getElementById("vessel-floating-video")!.shadowRoot!.querySelector("video")!
  expect(video.controls).toBe(true)
  expect(document.getElementById("vessel-floating-video")!.shadowRoot!.querySelector<HTMLSelectElement>("select")!.hidden).toBe(false)
  floatingVideoGuest("close")
  expect(document.getElementById("vessel-floating-video")).toBeNull()
  expect(document.querySelector("#host > video")).toBeTruthy()
})
