import { expect, it } from "vitest"
import { createFileDragIntent, filesToMove } from "../../src/renderer/src/components/workspace/components/layout-aside/layout-workspace-sidebar/file-drag-intent"

it("requires deliberate movement from pointer-down, then latches activation until dragend", () => {
  const drag = createFileDragIntent()
  drag.press("/project/a.vue", 100, 100)
  drag.start("/project/a.vue", 104, 100)
  expect(drag.accept(106, 102)).toBe(false)
  expect(drag.accept(108, 108)).toBe(false)
  expect(drag.accept(112, 100)).toBe(true)
  expect(drag.accept(101, 101)).toBe(true)
  drag.reset()
  drag.start("/project/b.vue", 100, 100)
  expect(drag.accept(104, 100)).toBe(false)
  drag.reset()
  expect(drag.accept(0, 0)).toBe(true)
})

it("ignores same-folder drops and rejects self/descendant moves without partially moving a selection", () => {
  expect(filesToMove(["/project/src/index.vue"], "/project/src/")).toEqual([])
  expect(filesToMove(["/project/src", "/project/a.txt"], "/project/src/child")).toEqual([])
  expect(filesToMove(["/project/src"], "/project/src")).toEqual([])
  expect(filesToMove(["/project/src/index.vue", "/project/a.txt", "/project/a.txt"], "/project/src")).toEqual(["/project/a.txt"])
  expect(filesToMove(["C:\\project\\src\\index.vue"], "C:\\project\\src\\")).toEqual([])
  expect(filesToMove(["/index.vue"], "/")).toEqual([])
  expect(filesToMove(["/project/src/index.vue"], "/project/target")).toEqual(["/project/src/index.vue"])
})
