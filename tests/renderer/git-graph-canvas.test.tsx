import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import GitGraphCanvas from "@/pages/git/components/git-graph-canvas"
import type { OriginalGraphBootstrap } from "../../src/shared/original-git-graph"
vi.mock("@/components/git-graph/original-terminal", () => ({ OriginalGraphTerminal: () => <div>terminal</div> }))
vi.mock("@/pages/git/components/diff-viewer", () => ({ DiffViewer: ({ diffText }: any) => <pre>{diffText}</pre> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.documentElement.classList.remove("dark") })
function bootstrap(root: string): OriginalGraphBootstrap {
  return { initialState: { config: { graph: { colours: ["#0085d9"] } }, repos: { [root]: {} }, lastActiveRepo: root }, globalState: {}, workspaceState: {}, settings: {} } as any
}
function token(frame: HTMLIFrameElement) { return JSON.parse(new DOMParser().parseFromString(frame.srcdoc, "text/html").getElementById("vessel-git-graph-bootstrap")!.textContent!).token }
function send(frame: HTMLIFrameElement, type: string, payload: Record<string, unknown> = {}) {
  act(() => window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow!, data: { type: `vessel-git-graph-${type}`, token: token(frame), ...payload } })))
}
it("embeds the complete isolated original UI, routes requests and ignores foreign frames", async () => {
  const request = vi.fn(async () => ({ messages: [{ command: "viewScm", error: null }], actions: [{ kind: "scm" }] }))
  vi.stubGlobal("electronAPI", { git: { originalGraphBootstrap: vi.fn(async root => bootstrap(root)), originalGraphRequest: request } })
  const scm = vi.fn(); window.addEventListener("vessel:open-git-scm", scm)
  const { unmount } = render(<GitGraphCanvas root="/owning-project" />)
  const frame = await screen.findByTitle("Git Graph") as HTMLIFrameElement
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts")
  expect(frame.srcdoc).toContain('id="branchDropdown"'); expect(frame.srcdoc).toContain('id="settingsBtn"'); expect(frame.srcdoc).toContain("Show Remote Branches")
  expect(frame.srcdoc).toContain("Rename Branch"); expect(frame.srcdoc).toContain("Cherry Pick"); expect(frame.srcdoc).toContain("Repository Settings")
  const post = vi.spyOn(frame.contentWindow!, "postMessage")
  act(() => window.dispatchEvent(new MessageEvent("message", { source: window, data: { type: "vessel-git-graph-request", token: token(frame), message: { command: "viewScm" } } })))
  expect(request).not.toHaveBeenCalled()
  send(frame, "request", { message: { command: "viewScm" } })
  await waitFor(() => expect(request).toHaveBeenCalledWith("/owning-project", { command: "viewScm" }))
  await waitFor(() => expect(scm).toHaveBeenCalledOnce())
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "vessel-git-graph-response", messages: [{ command: "viewScm", error: null }] }), "*")
  unmount(); window.removeEventListener("vessel:open-git-scm", scm)
})
it("restores original view state and preserves in-flight replies while switching the theme", async () => {
  let finish!: (result: any) => void
  const request = vi.fn(() => new Promise(resolve => { finish = resolve }))
  vi.stubGlobal("electronAPI", { git: { originalGraphBootstrap: vi.fn(async root => bootstrap(root)), originalGraphRequest: request } })
  let view = render(<GitGraphCanvas root="/restore-original" />)
  const first = await screen.findByTitle("Git Graph") as HTMLIFrameElement
  send(first, "state", { state: { currentRepo: "/restore-original", findWidget: { text: "second", visible: true }, expandedCommit: { commitHash: "selected" } } })
  view.unmount(); view = render(<GitGraphCanvas root="/restore-original" />)
  const frame = await screen.findByTitle("Git Graph") as HTMLIFrameElement
  expect(frame.srcdoc).toContain('"commitHash":"selected"'); expect(frame.srcdoc).toContain('"text":"second"')
  const html = frame.srcdoc, post = vi.spyOn(frame.contentWindow!, "postMessage")
  send(frame, "request", { message: { command: "loadRepoInfo", repo: "/restore-original" } })
  await waitFor(() => expect(request).toHaveBeenCalledOnce())
  act(() => document.documentElement.classList.add("dark"))
  await waitFor(() => expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "vessel-git-graph-theme", dark: true }), "*"))
  await act(async () => finish({ messages: [{ command: "loadRepoInfo", error: null }], actions: [] }))
  expect(frame.srcdoc).toBe(html)
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ messages: [{ command: "loadRepoInfo", error: null }] }), "*")
})
it("does not deliver an older project's pending response to a new project", async () => {
  let finish!: (result: any) => void
  vi.stubGlobal("electronAPI", { git: { originalGraphBootstrap: vi.fn(async root => bootstrap(root)), originalGraphRequest: vi.fn(() => new Promise(resolve => { finish = resolve })) } })
  const { rerender } = render(<GitGraphCanvas root="/old-project" />)
  const previous = await screen.findByTitle("Git Graph") as HTMLIFrameElement
  send(previous, "request", { message: { command: "loadCommits", repo: "/old-project" } })
  rerender(<GitGraphCanvas root="/new-project" />)
  const current = await screen.findByTitle("Git Graph") as HTMLIFrameElement
  const post = vi.spyOn(current.contentWindow!, "postMessage")
  await act(async () => finish({ messages: [{ command: "loadCommits", commits: ["old"] }], actions: [] }))
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ messages: [{ command: "loadCommits", commits: ["old"] }] }), "*")
})
it("shows a recoverable error when the original frame fails instead of leaving a blank view", async () => {
  const load = vi.fn(async root => bootstrap(root))
  vi.stubGlobal("electronAPI", { git: { originalGraphBootstrap: load } })
  render(<GitGraphCanvas root="/failed-frame" />)
  const frame = await screen.findByTitle("Git Graph") as HTMLIFrameElement
  send(frame, "error", { message: "startup failed" })
  expect(screen.getByRole("alert").textContent).toContain("startup failed")
  expect(screen.queryByTitle("Git Graph")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "重新加载 Git Graph" }))
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  expect(await screen.findByTitle("Git Graph")).toBeTruthy()
})
it("offers reload when the frame never initializes", async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal("electronAPI", { git: { originalGraphBootstrap: vi.fn(async root => bootstrap(root)) } })
    render(<GitGraphCanvas root="/blocked-frame" />)
    await act(async () => { await Promise.resolve() })
    expect(screen.getByTitle("Git Graph")).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(screen.getByRole("alert").textContent).toContain("初始化超时")
    expect(screen.getByRole("button", { name: "重新加载 Git Graph" })).toBeTruthy()
  } finally { vi.useRealTimers() }
})
