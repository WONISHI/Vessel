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
  // English words that are also UI labels must remain untouched when they are repository data.
  git("remote", "add", "General", "https://example.test/General/Remote.git")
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
    expect(input.placeholder).toBe("查找提交")
    expect(doc.getElementById("findPosition")?.textContent).toBe("无匹配结果")
    expect(doc.getElementById("findCaseSensitive")?.title).toBe("区分大小写")
    expect(doc.getElementById("findRegex")?.title).toBe("使用正则表达式")
    expect(doc.getElementById("findPrev")?.title).toContain("上一个匹配项")
    expect(doc.getElementById("findNext")?.title).toContain("下一个匹配项")
    input.value = "second"
    input.dispatchEvent(new dom.window.KeyboardEvent("keyup", { bubbles: true, key: "d" }))
    await waitFor(() => expect(doc.querySelectorAll(".findMatch")).toHaveLength(1))
    expect(doc.querySelectorAll("tr.findCurrentCommit")).toHaveLength(1)
    expect(doc.getElementById("findPosition")?.textContent).toBe("1 / 1")
    input.value = "SECOND"
    input.dispatchEvent(new dom.window.KeyboardEvent("keyup", { bubbles: true, key: "d" }))
    await waitFor(() => expect(states.at(-1)?.findWidget.text).toBe("SECOND"))
    click(doc.getElementById("findCaseSensitive"))
    expect(doc.getElementById("findPosition")?.textContent).toBe("无匹配结果")
    click(doc.getElementById("findCaseSensitive"))
    expect(doc.getElementById("findPosition")?.textContent).toBe("1 / 1")
    input.value = "["
    input.dispatchEvent(new dom.window.KeyboardEvent("keyup", { bubbles: true, key: "[" }))
    click(doc.getElementById("findRegex"))
    await waitFor(() => expect(doc.querySelector(".findWidget")?.getAttribute("data-error")).toContain("正则表达式无效："))
    input.value = "first|second"
    input.dispatchEvent(new dom.window.KeyboardEvent("keyup", { bubbles: true, key: "d" }))
    await waitFor(() => expect(doc.getElementById("findPosition")?.textContent).toBe("1 / 2"))
    expect(doc.querySelector(".findWidget")?.hasAttribute("data-error")).toBe(false)
    click(doc.getElementById("findNext"))
    expect(doc.getElementById("findPosition")?.textContent).toBe("2 / 2")
    click(doc.getElementById("findPrev"))
    expect(doc.getElementById("findPosition")?.textContent).toBe("1 / 2")
    click(doc.getElementById("findClose"))

    click(doc.querySelector("tr.commit[data-id='0'] td:nth-child(2)"))
    await waitFor(() => expect(doc.getElementById("cdvSummary")?.textContent).toContain("second commit"))
    expect(commands).toContain("commitDetails")
    expect(doc.getElementById("cdvFiles")?.textContent).toContain("file.txt")
    expect(states.at(-1)?.expandedCommit.commitHash).toBe(head)
    const metadata = doc.querySelector(".cdvSummaryKeyValues")!
    expect([...metadata.querySelectorAll("b")].map(item => item.textContent)).toEqual(["提交哈希：", "父提交：", "作者：", "提交者：", "提交时间："])
    expect(metadata.textContent).toContain(head)
    expect(metadata.textContent).toContain(first)
    expect(metadata.textContent).toContain("Webview Test")
    expect(metadata.querySelector('a[href="mailto:view@test"]')).toBeTruthy()
    expect(metadata.textContent).not.toMatch(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/)
    expect(doc.querySelector("#commitTable td.dateCol")?.textContent).toMatch(/\d{4}年\d{1,2}月\d{1,2}日/)
    expect(doc.getElementById("cdvClose")?.title).toBe("关闭")
    expect(doc.getElementById("cdvFileViewTypeTree")?.title).toBe("文件树视图")
    expect(doc.getElementById("cdvFileViewTypeList")?.title).toBe("文件列表视图")

    click(doc.querySelector("tr.commit[data-id='1'] td:nth-child(2)"), { ctrlKey: true })
    await waitFor(() => expect(commands).toContain("compareCommits"))
    await waitFor(() => expect(doc.getElementById("cdvSummary")?.textContent).toContain("正在显示从"))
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
    await waitFor(() => expect(doc.getElementById("settingsContent")?.textContent).toContain("远程配置"))
    expect(doc.querySelector("#settingsWidget h2")?.textContent).toBe("仓库设置")
    expect([...doc.querySelectorAll("#settingsContent h3")].map(item => item.textContent)).toEqual([
      "常规", "用户信息", "远程配置", "问题关联", "创建拉取请求", "Git Graph 配置"
    ])
    const panel = doc.getElementById("settingsContent")!
    expect(panel.textContent).toContain("显示贮藏")
    expect(panel.textContent).toContain("显示标签")
    expect(panel.textContent).toContain("包含仅在 reflog 中出现的提交")
    expect(panel.textContent).toContain("仅沿提交的第一父节点追溯")
    expect(panel.textContent).toContain("Webview Test")
    expect(panel.textContent).toContain("General")
    expect(panel.textContent).toContain("https://example.test/General/Remote.git")
    expect(doc.querySelector(".fetchRemote")?.getAttribute("title")).toContain("从远程仓库抓取")
    const closeDialog = () => { expect(doc.getElementById("dialogSecondaryAction")?.textContent).toBe("取消"); click(doc.getElementById("dialogSecondaryAction")) }
    click(doc.getElementById("editRepoName"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("设置此仓库的显示名称")
    expect(doc.getElementById("dialogAction")?.textContent).toBe("保存名称")
    closeDialog()
    click(doc.getElementById("editInitialBranches"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("当前检出的分支")
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("指定分支")
    closeDialog()
    click(doc.getElementById("editUserDetails"))
    expect((doc.getElementById("dialogInput0") as HTMLInputElement).value).toBe("Webview Test")
    expect(doc.getElementById("dialogAction")?.textContent).toBe("保存用户信息")
    closeDialog()
    click(doc.querySelector(".editRemote"))
    expect((doc.getElementById("dialogInput0") as HTMLInputElement).value).toBe("General")
    expect((doc.getElementById("dialogInput1") as HTMLInputElement).value).toBe("https://example.test/General/Remote.git")
    expect((doc.getElementById("dialogInput2") as HTMLInputElement).placeholder).toBe("留空则使用抓取地址")
    expect(doc.getElementById("dialogAction")?.textContent).toBe("保存修改")
    closeDialog()
    click(doc.getElementById("settingsAddRemote"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("立即抓取")
    closeDialog()
    click(doc.getElementById("editIssueLinking"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("问题正则表达式")
    ;(doc.getElementById("dialogInput0") as HTMLInputElement).value = "invalid"
    click(doc.getElementById("dialogAction"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("正则表达式必须包含至少一个捕获组")
    expect(doc.getElementById("dialogAction")?.textContent).toBe("返回修改")
    click(doc.getElementById("dialogAction"))
    ;(doc.getElementById("dialogInput0") as HTMLInputElement).value = "#(\\d+)"
    ;(doc.getElementById("dialogInput1") as HTMLInputElement).value = "https://example.test/General/Remote/issues/$1"
    click(doc.getElementById("dialogAction"))
    await waitFor(() => expect(doc.getElementById("removeIssueLinking")).toBeTruthy())
    expect(panel.textContent).toContain("#(\\d+)")
    expect(panel.textContent).toContain("https://example.test/General/Remote/issues/$1")
    click(doc.getElementById("editPullRequestIntegration"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("配置拉取请求创建（第 1/2 步）")
    expect(doc.getElementById("dialogAction")?.textContent).toBe("下一步")
    click(doc.getElementById("dialogAction"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("源仓库所有者")
    expect((doc.getElementById("dialogInput1") as HTMLInputElement).value).toBe("General")
    expect((doc.getElementById("dialogInput2") as HTMLInputElement).value).toBe("Remote")
    expect(doc.getElementById("dialogSecondaryAction")?.textContent).toBe("上一步")
    click(doc.getElementById("dialogSecondaryAction"))
    closeDialog()
    click(doc.getElementById("exportRepositoryConfig"))
    expect(doc.querySelector(".dialogContent")?.textContent).toContain("供协作者使用相同配置")
    expect(doc.getElementById("dialogAction")?.textContent).toBe("确认导出")
    closeDialog()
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
