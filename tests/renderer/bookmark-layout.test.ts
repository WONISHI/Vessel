import { expect, it } from "vitest"
import { createGroup, deleteGroup, groupToken, moveGroupOnBar, moveToBar, moveToGroup, normalizeLayout, renameGroup, resolveBar, bookmarkToken as b, EMPTY_LAYOUT } from "@/pages/browser/components/bookmark-bar/components/bookmark-layout"

const items = ["a", "b", "c", "d"].map((url) => ({ url, title: url }))
const start = normalizeLayout(EMPTY_LAYOUT, items.map((item) => item.url))
const tokens = (layout: Parameters<typeof resolveBar>[1]) => resolveBar(items, layout).map((entry) => (entry.kind === "group" ? `[${entry.group.name}:${entry.members.map((item) => item.url).join("")}]` : entry.item.url))

it("shows every bookmark in saved order when there is no layout", () => {
  expect(tokens(EMPTY_LAYOUT)).toEqual(["a", "b", "c", "d"])
})

it("groups bookmarks, keeps each in one place, and orders the bar by tokens", () => {
  let layout = createGroup(start, "常用", "g1")
  layout = moveToGroup(layout, "b", "g1")
  layout = moveToGroup(layout, "d", "g1")
  expect(tokens(layout)).toEqual(["a", "c", "[常用:bd]"])
  layout = moveToGroup(layout, "b", "g1")
  expect(layout.groups[0].urls).toEqual(["d", "b"])
  layout = moveGroupOnBar(layout, "g1", b("a"))
  expect(tokens(layout)).toEqual(["[常用:db]", "a", "c"])
  layout = moveToBar(layout, "c", b("a"))
  expect(tokens(layout)).toEqual(["[常用:db]", "c", "a"])
})

it("pulls a bookmark out of its group back onto the bar at the drop position", () => {
  let layout = moveToGroup(createGroup(start, "g", "g1"), "a", "g1")
  layout = moveToBar(layout, "a", b("c"))
  expect(layout.groups[0].urls).toEqual([])
  expect(tokens(layout)).toEqual(["b", "a", "c", "d", "[g:]"])
})

it("renames, and deleting a group hands its bookmarks back where the group stood", () => {
  let layout = createGroup(start, "x", "g1", ["b", "c"])
  layout = moveGroupOnBar(layout, "g1", b("a"))
  layout = renameGroup(layout, "g1", "  工作  ")
  expect(layout.groups[0].name).toBe("工作")
  expect(renameGroup(layout, "g1", "   ").groups[0].name).toBe("工作")
  expect(tokens(deleteGroup(layout, "g1"))).toEqual(["b", "c", "a", "d"])
})

it("cleans a stored layout against the bookmarks that still exist", () => {
  const stored = { groups: [{ id: "g1", name: "n", urls: ["a", "gone", "a", "b"] }, { id: "g1", name: "dup", urls: [] }, { id: "g2", name: "", urls: ["b"] }], bar: [b("a"), b("c"), b("gone"), groupToken("g2"), groupToken("nope"), b("c")] }
  const layout = normalizeLayout(stored, ["a", "b", "c", "d"])
  expect(layout.groups).toEqual([{ id: "g1", name: "n", urls: ["a", "b"] }, { id: "g2", name: "未命名分组", urls: [] }])
  expect(layout.bar).toEqual([b("c"), groupToken("g2"), b("d"), groupToken("g1")])
  expect(normalizeLayout("junk", ["a"])).toEqual({ groups: [], bar: [b("a")] })
})
