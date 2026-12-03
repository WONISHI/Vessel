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
    expect(doc.getElementById("controls")?.textContent).toContain("Branches:")
    expect(doc.getElementById("controls")?.textContent).toContain("Show Remote Branches")
    expect(doc.querySelector("#commitTable th.dateCol")?.textContent).toBe("Date")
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
    expect(doc.body.textContent).toContain("Rename Branch")
    expect(doc.body.textContent).toContain("Rebase")
    click([...doc.querySelectorAll(".contextMenuItem")].find(item => item.textContent?.startsWith("Rename Branch"))!)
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
