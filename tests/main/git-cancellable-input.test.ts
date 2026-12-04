import { access, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { expect, it } from "vitest"
import { runCancellableGit } from "@main/modules/git/cancellable-git"

it("passes editor buffers through stdin and terminates an already running Git subprocess", async () => {
  const root = await mkdtemp(join(tmpdir(), "vessel-git-cancel-input-")), controller = new AbortController()
  let operation: Promise<unknown> | undefined
  try {
    const input = "const value = '你好'\n"
    const result = await runCancellableGit(["hash-object", "--stdin"], root, new AbortController().signal, "cancelled", input)
    const expected = createHash("sha1").update(`blob ${Buffer.byteLength(input)}\0${input}`).digest("hex")
    expect(result).toMatchObject({ exitCode: 0, stdout: `${expected}\n` })
    operation = runCancellableGit(["-c", "alias.vessel-wait=!echo ready > .started; sleep 20", "vessel-wait"], root, controller.signal, "cancelled").catch(error => error)
    let started = false
    for (let index = 0; index < 200; index++) {
      try { await access(join(root, ".started")); started = true; break } catch { await new Promise(resolve => setTimeout(resolve, 10)) }
    }
    expect(started).toBe(true)
    controller.abort()
    expect(await operation).toMatchObject({ message: "cancelled" })
  } finally { controller.abort(); await operation; await rm(root, { recursive: true, force: true }) }
}, 5000)
