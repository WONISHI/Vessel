import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { GitCloneDialog } from "@/pages/git/components/git-clone-dialog"
import { GitToolbar } from "@/pages/git/components/git-toolbar"
import type { GitPageModel } from "@/pages/git/hooks/use-git-page"

vi.mock("@vessel/react-router", () => ({ useRouter: () => ({ push: vi.fn() }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const stub = (git: Record<string, unknown>) => vi.stubGlobal("electronAPI", { git })

it("clones straight away when the remote has a single branch, without asking which one", async () => {
  const lsRemote = vi.fn().mockResolvedValue({ branches: ["main"], head: "main" })
  const cloneRepository = vi.fn().mockResolvedValue("/projects/repo")
  stub({ lsRemote, cloneRepository })
  const cloned = vi.fn(), close = vi.fn()
  render(<GitCloneDialog parent="/projects" onClose={close} onCloned={cloned} />)
  expect(screen.getByRole("button", { name: "连接" }).hasAttribute("disabled")).toBe(true)
  fireEvent.change(screen.getByLabelText("仓库地址"), { target: { value: "  git@github.com:a/repo.git " } })
  fireEvent.click(screen.getByRole("button", { name: "连接" }))
  expect(await screen.findByText(/仅有一个分支/)).toBeTruthy()
  expect(screen.queryByRole("combobox", { name: "分支" })).toBeNull()
  expect(lsRemote).toHaveBeenCalledWith("git@github.com:a/repo.git")
  fireEvent.click(screen.getByRole("button", { name: "克隆" }))
  await waitFor(() => expect(cloned).toHaveBeenCalledWith("/projects/repo"))
  expect(cloneRepository).toHaveBeenCalledWith("git@github.com:a/repo.git", "/projects", "main")
  expect(close).toHaveBeenCalled()
})

it("offers a branch picker defaulting to the remote HEAD when there are several, and can step back", async () => {
  stub({ lsRemote: vi.fn().mockResolvedValue({ branches: ["dev", "main"], head: "main" }), cloneRepository: vi.fn() })
  render(<GitCloneDialog parent="/projects" onClose={vi.fn()} onCloned={vi.fn()} />)
  fireEvent.change(screen.getByLabelText("仓库地址"), { target: { value: "https://h/a/repo.git" } })
  fireEvent.click(screen.getByRole("button", { name: "连接" }))
  const picker = await screen.findByRole("combobox", { name: "分支" })
  expect(picker.textContent).toContain("main")
  expect(screen.getByRole("heading", { name: "选择分支" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "上一步" }))
  expect(screen.getByLabelText("仓库地址")).toBeTruthy()
})

it("keeps the dialog on the address step when the remote cannot be reached", async () => {
  stub({ lsRemote: vi.fn().mockRejectedValue(new Error("Error invoking remote method 'git:ls-remote': Error: 仓库不存在")), cloneRepository: vi.fn() })
  render(<GitCloneDialog parent="/projects" onClose={vi.fn()} onCloned={vi.fn()} />)
  fireEvent.change(screen.getByLabelText("仓库地址"), { target: { value: "https://h/missing.git" } })
  fireEvent.click(screen.getByRole("button", { name: "连接" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "连接" }).hasAttribute("disabled")).toBe(false))
  expect(screen.getByLabelText("仓库地址")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "克隆" })).toBeNull()
})

it("dims the repository settings button without a repository and offers cloning from the project menu", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const startClone = vi.fn()
  const g = { repoPath: "", libraryProjects: [], isRepo: false, loading: false, remoteOperation: null, status: null, stashes: [], setRepoPath: vi.fn(), startClone } as unknown as GitPageModel
  render(<GitToolbar g={g} />)
  const settings = screen.getByRole("button", { name: /设置/ })
  expect(settings.hasAttribute("disabled")).toBe(true)
  expect(settings.className).toContain("disabled:opacity-40")
  fireEvent.keyDown(screen.getByRole("button", { name: "未选择仓库" }), { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: /克隆项目/ }))
  expect(startClone).toHaveBeenCalledOnce()
})

it("opens another local folder as the repository without touching the workspace database", async () => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn() })
  const setRepoPath = vi.fn()
  const pickRepositoryDirectory = vi.fn().mockResolvedValue("/picked/repo")
  const openDirectory = vi.fn()
  vi.stubGlobal("electronAPI", { openDirectory, git: { pickRepositoryDirectory } })
  const g = { repoPath: "", libraryProjects: [], isRepo: false, loading: false, remoteOperation: null, status: null, stashes: [], setRepoPath, startClone: vi.fn() } as unknown as GitPageModel
  render(<GitToolbar g={g} />)
  fireEvent.keyDown(screen.getByRole("button", { name: "未选择仓库" }), { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: /打开本地其他目录/ }))
  await waitFor(() => expect(setRepoPath).toHaveBeenCalledWith("/picked/repo"))
  expect(openDirectory).not.toHaveBeenCalled()
})
