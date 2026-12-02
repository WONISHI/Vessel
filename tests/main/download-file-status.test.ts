import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { downloadFileStatuses } from "@main/browser/download-file-status"
it("distinguishes existing files from deleted paths and directories without removing records", async () => {
  const root = await mkdtemp(join(tmpdir(), "download-status-"))
  try {
    const file = join(root, "file.txt")
    await writeFile(file, "content")
    const entries = [file, join(root, "missing.txt"), root, file].map((path, index) => ({ id: index + 1, name: "file", path, size: 7, savedAt: 1, source: "download" as const }))
    expect((await downloadFileStatuses(entries)).map(entry => entry.fileStatus)).toEqual(["available", "missing", "missing", "available"])
    expect(entries).toHaveLength(4)
  } finally { await rm(root, { recursive: true, force: true }) }
})
