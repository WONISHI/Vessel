import { expect, it } from "vitest"
import { findRequestByKey, keySuggestions, requestHints, scriptContextAt } from "@/pages/postman/lib/script-hints"
import type { ApiRequestRecord } from "@vessel/type"

const request = (partial: Partial<ApiRequestRecord>): ApiRequestRecord => ({ id: "r1", collectionId: null, name: "用户列表", method: "POST", url: "{{base}}/users?page=1&size=10", headers: JSON.stringify([{ key: "Authorization", value: "{{token}}", enabled: true }]), params: "[]", bodyType: "raw", rawType: "json", bodyContent: '{"keyword":"","deptId":1}', authType: "none", authConfig: "{}", tests: "", updatedAt: 0, ...partial })

it("detects the quoted argument of use() as a request context", () => {
  expect(scriptContextAt("use('")).toEqual({ kind: "request", prefix: "" })
  expect(scriptContextAt("queue([use(\"用户")).toEqual({ kind: "request", prefix: "用户" })
  expect(scriptContextAt("use( `abc")).toEqual({ kind: "request", prefix: "abc" })
  expect(scriptContextAt("use('abc')")).toBeNull()
  expect(scriptContextAt("console.log('use")).toBeNull()
})

it("detects a key position inside params / headers / body and which request it belongs to", () => {
  expect(scriptContextAt("use('r1').params({ ")).toEqual({ kind: "keys", method: "params", target: "r1", typed: "" })
  expect(scriptContextAt("use('r1').params({ page: 1, si")).toEqual({ kind: "keys", method: "params", target: "r1", typed: "si" })
  expect(scriptContextAt("a = use(\"用户列表\")\n  .headers({ Auth")).toEqual({ kind: "keys", method: "headers", target: "用户列表", typed: "Auth" })
  expect(scriptContextAt("use('r1').params({ page: 1 }).body({ ")).toEqual({ kind: "keys", method: "body", target: "r1", typed: "" })
  expect(scriptContextAt("use('r1').params({ page: ")).toBeNull()
  expect(scriptContextAt("use('r1').params({ a: 1 })")).toBeNull()
  expect(scriptContextAt("foo.params({ ")).toBeNull()
})

it("collects names a script can pass, labelled by how they are applied", () => {
  const hints = requestHints(request({}))
  expect(hints.placeholders).toEqual(["base", "token"])
  expect(hints.query).toEqual(["page", "size"])
  expect(hints.body).toEqual(["keyword", "deptId"])
  expect(keySuggestions(request({}), "params")).toEqual([
    { key: "base", note: "占位符 {{}}" }, { key: "token", note: "占位符 {{}}" }, { key: "page", note: "Query 参数" }, { key: "size", note: "Query 参数" }, { key: "keyword", note: "JSON 字段" }, { key: "deptId", note: "JSON 字段" }
  ])
  expect(keySuggestions(request({}), "headers")).toEqual([{ key: "Authorization", note: "请求头" }])
  expect(keySuggestions(request({}), "body").map((item) => item.key)).toEqual(["keyword", "deptId"])
  const form = request({ bodyType: "x-www-form-urlencoded", bodyContent: JSON.stringify([{ key: "name", value: "", enabled: true }]), url: "https://h/x" })
  expect(keySuggestions(form, "params")).toEqual([{ key: "token", note: "占位符 {{}}" }, { key: "name", note: "表单字段" }])
})

it("finds a request by id first, then by name", () => {
  const list = [request({ id: "a", name: "b" }), request({ id: "b", name: "a" })]
  expect(findRequestByKey(list, "a")?.name).toBe("b")
  expect(findRequestByKey(list, "nope")).toBeUndefined()
})
