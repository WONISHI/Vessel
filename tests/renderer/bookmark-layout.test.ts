import { expect, it } from "vitest"
import { createGroup, createSubgroup, deleteGroup, groupBookmarksByDomain, groupToken, moveGroupOnBar, moveGroupToGroup, moveOutOfGroup, moveToBar, moveToGroup, normalizeLayout, renameGroup, resolveBar, resolveGroups, bookmarkToken as b, EMPTY_LAYOUT } from "@/pages/browser/components/bookmark-bar/components/bookmark-layout"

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

it("groups matching loose bookmarks, leaves manually assigned URLs alone and adds later arrivals", () => {
  const [first, other, second, assigned, later] = ["https://code.test/a", "https://docs.code.test/a", "http://code.test:8080/b", "https://code.test/manual", "https://code.test/new"]
  const urls = [first, other, second, assigned, later]
  let layout = createGroup(normalizeLayout(null, urls.slice(0, -1)), "手动", "manual", [assigned])
  layout = groupBookmarksByDomain(layout)
  expect(layout.bar).toEqual([groupToken("domain:code.test"), b(other), groupToken("manual")])
  expect(layout.groups.find((group) => group.id === "manual")?.urls).toEqual([assigned])
  layout = renameGroup(layout, "domain:code.test", "我的站点")
  layout = groupBookmarksByDomain(normalizeLayout(layout, urls))
  expect(layout.groups.find((group) => group.domain === "code.test")).toMatchObject({ name: "我的站点", urls: [first, second, later] })
  layout = groupBookmarksByDomain(normalizeLayout(moveToBar(layout, first), urls))
  expect(layout.bar).toContain(b(first))
  layout = groupBookmarksByDomain(normalizeLayout(deleteGroup(layout, "domain:code.test"), urls))
  expect(layout.groups.map((group) => group.id)).toEqual(["manual"])
})

it("keeps children off the root bar, prevents cycles and keeps descendants when deleting folders", () => {
  let layout = createGroup(start, "父分组", "root", ["a"])
  layout = createSubgroup(layout, "root", "子分组", "child")
  layout = createSubgroup(layout, "child", "孙分组", "leaf")
  layout = moveToGroup(moveToGroup(layout, "b", "child"), "c", "leaf")
  layout = normalizeLayout({ ...layout, bar: [...layout.bar, groupToken("child")] }, items.map((item) => item.url))
  expect(layout.bar).toEqual([b("d"), groupToken("root")])
  expect(resolveGroups(items, layout)[0]).toMatchObject({ count: 3, children: [{ count: 2, children: [{ count: 1 }] }] })
  expect(moveGroupToGroup(layout, "root", "leaf")).toBe(layout)
  expect(moveGroupOnBar(layout, "child").groups[1].parentId).toBeUndefined()
  expect(moveOutOfGroup(layout, "b", "child").groups[0].urls).toEqual(["a", "b"])
  const deleted = deleteGroup(layout, "child")
  expect(deleted.groups).toMatchObject([{ id: "root", urls: ["a", "b"] }, { id: "leaf", parentId: "root", urls: ["c"] }])
  expect(deleteGroup(deleted, "root").bar).toEqual([b("d"), groupToken("leaf"), b("a"), b("b")])
})

it("recovers parent references that point to deleted folders or form a cycle", () => {
  const layout = normalizeLayout({ groups: [
    { id: "a", name: "A", parentId: "b", urls: ["a"] },
    { id: "b", name: "B", parentId: "a", urls: ["b"] },
    { id: "c", name: "C", parentId: "missing", urls: ["c"] }
  ] }, ["a", "b", "c"])
  expect(layout.groups.map((group) => group.parentId)).toEqual([undefined, undefined, undefined])
  expect(layout.bar).toEqual([groupToken("a"), groupToken("b"), groupToken("c")])
})
