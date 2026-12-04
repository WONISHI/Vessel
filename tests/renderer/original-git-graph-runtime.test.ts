import { execFileSync } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { JSDOM, VirtualConsole } from "jsdom"
import { expect, it } from "vitest"
import { waitFor } from "@testing-library/react"
import { OriginalGraphService } from "@main/modules/git/original-graph"
import { originalGraphDocument } from "@/components/git-graph/original-document"

it("runs the complete upstream scripts through repo loading, search, details, comparison, menus and settings", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vessel-original-webview-"))
  const root = join(temporary, "repo")
  execFileSync("git", ["init", "--quiet", "-b", "main", root])
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  git("config", "user.name", "Webview Test"); git("config", "user.email", "view@test"); git("config", "commit.gpgSign", "false")
  await writeFile(join(root, "file.txt"), "first\n"); git("add", "."); git("commit", "--quiet", "-m", "first commit")
  const first = git("rev-parse", "HEAD")
  await writeFile(join(root, "file.txt"), "first\nsecond\n"); git("commit", "--quiet", "-am", "second commit")
  const head = git("rev-parse", "HEAD")
  git("branch", "feature/ui", first); git("tag", "v1", first)
  const service = new OriginalGraphService(join(temporary, "state.json"))
  const commands: string[] = [], failures: string[] = [], states: any[] = []
  const native = { copy: async () => {}, openExternal: async () => {}, chooseArchive: async () => null }
  let live = true
  const html = originalGraphDocument(await service.bootstrap(root), "runtime-test", null, false)
  const console = new VirtualConsole()
  console.on("jsdomError", error => failures.push(error.message))
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://vessel.test/git-graph", virtualConsole: console,
    beforeParse(window) {
      window.HTMLElement.prototype.scrollIntoView = () => {}
      window.HTMLElement.prototype.scroll = () => {}
      window.HTMLElement.prototype.scrollTo = () => {}
      window.postMessage = ((data: any) => {
        if (data.type === "vessel-git-graph-state") states.push(data.state)
        if (data.type !== "vessel-git-graph-request") return
        commands.push(data.message.command)
        void service.request(root, data.message, native).then(result => {
          if (live) window.dispatchEvent(new window.MessageEvent("message", { data: { type: "vessel-git-graph-response", token: "runtime-test", messages: result.messages }, source: window }))
        }).catch(error => failures.push(String(error)))
      }) as any
    }
  })
  const doc = dom.window.document
  const click = (element: Element | null, options: MouseEventInit = {}) => { expect(element).toBeTruthy(); element!.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, ...options })) }
  try {
    await waitFor(() => expect({ failures, commands, rows: doc.querySelectorAll("#commitTable tr.commit").length }).toMatchObject({ failures: [], rows: 2 }))
    expect(doc.querySelectorAll("#commitGraph circle")).toHaveLength(2)
    expect(doc.getElementById("controls")?.textContent).toContain("分支：")
    expect(doc.getElementById("controls")?.textContent).toContain("显示远程分支")
    expect(doc.querySelector("#commitTable th.dateCol")?.textContent).toBe("提交时间")
    expect(doc.querySelector(".gitRef.head[data-name='feature/ui']")).toBeTruthy()
    expect(doc.querySelector(".gitRef.tag[data-name='v1']")).toBeTruthy()

    click(doc.getElementById("findBtn"))
    const input = doc.getElementById("findInput") as HTMLInputElement
    expect(input.disabled).toBe(false)
    input.value = "second"
    input.dispatchEvent(new dom.window.KeyboardEvent("keyup", { bubbles: true, key: "d" }))
    await waitFor(() => expect(doc.querySelectorAll(".findMatch")).toHaveLength(1))
    expect(doc.querySelectorAll("tr.findCurrentCommit")).toHaveLength(1)
    click(doc.getElementById("findClose"))

    click(doc.querySelector("tr.commit[data-id='0'] td:nth-child(2)"))
    await waitFor(() => expect(doc.getElementById("cdvSummary")?.textContent).toContain("second commit"))
    expect(commands).toContain("commitDetails")
    expect(doc.getElementById("cdvFiles")?.textContent).toContain("file.txt")
    expect(states.at(-1)?.expandedCommit.commitHash).toBe(head)

    click(doc.querySelector("tr.commit[data-id='1'] td:nth-child(2)"), { ctrlKey: true })
    await waitFor(() => expect(commands).toContain("compareCommits"))
    await waitFor(() => expect(doc.getElementById("cdvSummary")?.textContent).toContain("Displaying all changes"))
    expect(states.at(-1)?.expandedCommit.compareWithHash).toBe(first)

    const branch = doc.querySelector(".gitRef.head[data-name='main']")!
    branch.dispatchEvent(new dom.window.MouseEvent("contextmenu", { bubbles: true, clientX: 100, clientY: 100 }))
    expect(doc.querySelector(".contextMenu")?.textContent).toContain("重命名分支")
    expect(doc.querySelector(".contextMenu")?.textContent).toContain("复制分支名")
    click([...doc.querySelectorAll(".contextMenuItem")].find(item => item.textContent?.startsWith("重命名分支"))!)
    const name = doc.getElementById("dialogInput0") as HTMLInputElement
    expect(name.value).toBe("main"); name.value = "renamed-main"
    name.dispatchEvent(new dom.window.KeyboardEvent("keyup", { bubbles: true, key: "n" }))
    click(doc.getElementById("dialogAction"))
    await waitFor(() => expect(commands).toContain("renameBranch"))
    await waitFor(() => expect(doc.querySelector(".gitRef.head[data-name='renamed-main']")).toBeTruthy())
    expect(git("branch", "--show-current")).toBe("renamed-main")
    click(doc.getElementById("settingsBtn"))
    await waitFor(() => expect(doc.getElementById("settingsContent")?.textContent).toContain("Remote Configuration"))
    expect(commands).toContain("loadConfig")
    expect(failures).toEqual([])
  } finally { live = false; dom.window.close(); service.dispose(); await rm(temporary, { recursive: true, force: true }) }
})

it("redraws restored commits when a reopened iframe becomes visible without reloading its data", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vessel-graph-reopen-"))
  const root = join(temporary, "repo")
  execFileSync("git", ["init", "--quiet", "-b", "main", root])
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  git("config", "user.name", "Test"); git("config", "user.email", "test@example.com"); git("config", "commit.gpgSign", "false")
  await writeFile(join(root, "file.txt"), "one\n"); git("add", "."); git("commit", "-qm", "first")
  await writeFile(join(root, "file.txt"), "two\n"); git("commit", "-qam", "second")
  const service = new OriginalGraphService(join(temporary, "state.json"))
  const native = { copy: async () => {}, openExternal: async () => {}, chooseArchive: async () => null }
  let live: JSDOM | undefined, saved: any, hidden = false
  const errors: string[] = [], pending = new Set<Promise<void>>()
  const open = async (state: unknown) => {
    const console = new VirtualConsole()
    console.on("jsdomError", error => errors.push(error.message))
    const dom = new JSDOM(originalGraphDocument(await service.bootstrap(root), "reopen-test", state, false), {
      runScripts: "dangerously", pretendToBeVisual: true, url: "https://vessel.test/git-graph", virtualConsole: console,
      beforeParse(window) {
        window.HTMLElement.prototype.scroll = () => {}
        window.HTMLElement.prototype.scrollTo = () => {}
        window.HTMLElement.prototype.scrollIntoView = () => {}
        Object.defineProperty(window.HTMLElement.prototype, "clientHeight", { get() {
          if (hidden) return 0
          if (this.id === "tableColHeaders") return 31
          if (this.tagName === "TABLE") return 32 + this.querySelectorAll("tr.commit").length * 40
          return 600
        } })
        Object.defineProperty(window.HTMLElement.prototype, "clientWidth", { get() { return hidden ? 0 : 1200 } })
        window.postMessage = ((data: any) => {
          if (data.type === "vessel-git-graph-state") saved = structuredClone(data.state)
          if (data.type !== "vessel-git-graph-request") return
          const operation = service.request(root, data.message, native).then(result => {
            if (live?.window === window) window.dispatchEvent(new window.MessageEvent("message", { data: { type: "vessel-git-graph-response", token: "reopen-test", messages: result.messages }, source: window }))
          }).catch(error => { errors.push(String(error)) })
          pending.add(operation)
          void operation.finally(() => pending.delete(operation))
        }) as any
      }
    })
    live = dom
    await waitFor(() => expect(dom.window.document.querySelectorAll("#commitGraph circle")).toHaveLength(2))
    await waitFor(() => expect(pending.size).toBe(0))
    return dom
  }
  try {
    let dom = await open(null)
    expect(Number(dom.window.document.querySelector("#commitGraph svg")?.getAttribute("height"))).toBeGreaterThan(50)
    const state = saved
    dom.window.close(); live = undefined
    hidden = true
    dom = await open(state)
    expect(dom.window.document.querySelectorAll("tr.commit")).toHaveLength(2)
    expect(Number(dom.window.document.querySelector("#commitGraph svg")?.getAttribute("height"))).toBeLessThanOrEqual(0)
    hidden = false
    dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type: "vessel-git-graph-layout", token: "reopen-test" }, source: dom.window }))
    await waitFor(() => expect(Number(dom.window.document.querySelector("#commitGraph svg")?.getAttribute("height"))).toBeGreaterThan(50))
    expect(Number(dom.window.document.querySelector("#commitGraph svg")?.getAttribute("width"))).toBeGreaterThan(0)
    expect(dom.window.document.querySelectorAll("#commitGraph circle")).toHaveLength(2)
    expect(errors).toEqual([])
  } finally { live?.window.close(); live = undefined; await Promise.all(pending); service.dispose(); await rm(temporary, { recursive: true, force: true }) }
})

it("retains existing rows when loading more and sends only scroll position patches", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vessel-graph-incremental-")), root = join(temporary, "repo")
  execFileSync("git", ["init", "--quiet", "-b", "main", root])
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  git("config", "user.name", "Test"); git("config", "user.email", "test@test"); git("config", "commit.gpgSign", "false")
  for (let index = 0; index < 3; index++) { await writeFile(join(root, "file.ts"), `export const index = ${index}`); git("add", "."); git("commit", "--quiet", "-m", `commit ${index}`) }
  const service = new OriginalGraphService(join(temporary, "state.json")), messages: any[] = [], failures: string[] = []
  const bootstrap = await service.bootstrap(root)
  bootstrap.initialState.config.initialLoadCommits = 1
  bootstrap.initialState.config.loadMoreCommits = 1
  const console = new VirtualConsole(); console.on("jsdomError", error => failures.push(error.message))
  let live = true
  const pending = new Set<Promise<void>>()
  const dom = new JSDOM(originalGraphDocument(bootstrap, "incremental", null, false), { runScripts: "dangerously", pretendToBeVisual: true, url: "https://vessel.test", virtualConsole: console, beforeParse(window) {
    window.HTMLElement.prototype.scroll = () => {}
    window.HTMLElement.prototype.scrollTo = () => {}
    window.HTMLElement.prototype.scrollIntoView = () => {}
    window.postMessage = ((data: any) => {
      messages.push(data)
      if (data.type !== "vessel-git-graph-request") return
      const operation = service.request(root, data.message, { copy: async () => {}, openExternal: async () => {}, chooseArchive: async () => null }).then(result => {
        if (live) window.dispatchEvent(new window.MessageEvent("message", { data: { type: "vessel-git-graph-response", token: "incremental", messages: result.messages }, source: window }))
      }).catch(error => { failures.push(String(error)) })
      pending.add(operation); void operation.finally(() => pending.delete(operation))
    }) as any
  } })
  try {
    const doc = dom.window.document
    await waitFor(() => expect(doc.querySelectorAll("tr.commit")).toHaveLength(1))
    const first = doc.querySelector("tr.commit")
    doc.getElementById("loadMoreCommitsBtn")!.click()
    await waitFor(() => expect(doc.querySelectorAll("tr.commit").length).toBeGreaterThan(1))
    expect(doc.querySelector("tr.commit")).toBe(first)
    await waitFor(() => expect(pending.size).toBe(0))
    const fullStates = messages.filter(message => message.type === "vessel-git-graph-state").length
    const view = doc.getElementById("view")!
    view.scrollTop = 12; view.dispatchEvent(new dom.window.Event("scroll"))
    await waitFor(() => expect(messages.some(message => message.type === "vessel-git-graph-state-patch" && message.patch.scrollTop === 12)).toBe(true))
    expect(messages.filter(message => message.type === "vessel-git-graph-state")).toHaveLength(fullStates)
    expect(failures).toEqual([])
  } finally { live = false; dom.window.close(); await Promise.all(pending); service.dispose(); await rm(temporary, { recursive: true, force: true }) }
})
