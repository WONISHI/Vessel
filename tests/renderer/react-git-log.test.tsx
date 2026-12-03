import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { GitHistoryList } from "@/pages/git/components/git-history-list"
import type { GitPageModel } from "@/pages/git/hooks/use-git-page"
vi.mock("@/components/git-graph/original-terminal", () => ({ OriginalGraphTerminal: () => <div>terminal</div> }))
vi.mock("@/pages/git/components/diff-viewer", () => ({ DiffViewer: () => null }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it("opens the original full view from Git history, follows sidebar navigation and returns to file status", async () => {
  const root = "/history-repository", status = vi.fn()
  vi.stubGlobal("electronAPI", { git: {
    originalGraphBootstrap: vi.fn(async () => ({ initialState: { config: { graph: { colours: ["#0085d9"] } }, repos: { [root]: {} }, lastActiveRepo: root }, globalState: {}, workspaceState: {}, settings: {} })),
    originalGraphRequest: vi.fn(async () => ({ messages: [{ command: "viewScm", error: null }], actions: [{ kind: "scm" }] }))
  } })
  const model = { repoPath: root, commits: [{ hash: "head" }, { hash: "branch-tip" }], selectedCommitIndex: 0, historyFocusNonce: 0, setActiveTab: status } as unknown as GitPageModel
  const { rerender } = render(<GitHistoryList g={model} />)
  const frame = await screen.findByTitle("Git Graph") as HTMLIFrameElement
  const token = frame.srcdoc.match(/const vesselToken=("[^"\n]+")/)![1].slice(1, -1)
  const post = vi.spyOn(frame.contentWindow!, "postMessage")
  const send = (type: string, payload = {}) => act(() => window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow!, data: { type: `vessel-git-graph-${type}`, token, ...payload } })))
  send("ready")
  rerender(<GitHistoryList g={{ ...model, selectedCommitIndex: 1, historyFocusNonce: 1 }} />)
  await waitFor(() => expect(post).toHaveBeenCalledWith(expect.objectContaining({ messages: [expect.objectContaining({ command: "loadRepos", loadViewTo: { repo: root, commitDetails: { commitHash: "branch-tip", compareWithHash: null } } })] }), "*"))
  send("request", { message: { command: "viewScm" } })
  await waitFor(() => expect(status).toHaveBeenCalledWith("status"))
})
