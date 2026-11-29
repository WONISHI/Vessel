import { expect, it } from "vitest"
import { slimLastWorkspace } from "@main/modules/welcome/last-workspace"

it("drops the scanned file list from the remembered workspace but leaves everything else untouched", () => {
  const big = { name: "app", path: "/p", openCount: 3, files: Array.from({ length: 5000 }, (_, index) => ({ path: `/p/${index}.md` })) }
  const slim = slimLastWorkspace("welcome:lastWorkspace", big) as typeof big
  expect(slim).toEqual({ name: "app", path: "/p", openCount: 3, files: [] })
  expect(JSON.stringify(slim).length).toBeLessThan(200)
  expect(big.files).toHaveLength(5000)
  const already = { name: "a", files: [] }
  expect(slimLastWorkspace("welcome:lastWorkspace", already)).toBe(already)
  const other = { files: [1, 2] }
  expect(slimLastWorkspace("workspace-last", other)).toBe(other)
  expect(slimLastWorkspace("welcome:lastWorkspace", null)).toBeNull()
})
