import { expect, it } from "vitest"
import { generateSnippet, type NormalizedRequest } from "@/pages/postman/lib/codegen"

const request = (partial: Partial<NormalizedRequest>): NormalizedRequest => ({ method: "GET", url: "https://api.test/x", headers: [], body: { type: "none" }, ...partial })

it("produces the same shape as the browser's Copy as cURL for a JSON POST", () => {
  const curl = generateSnippet("curl", request({
    method: "POST",
    url: "https://gzyc-api.gba-itp.com/api/distinguish/talents/query",
    headers: [["accept", "application/json, text/plain, */*"], ["content-type", "application/json;charset=UTF-8"], ["x-tenant-id", "T20260101000001"]],
    body: { type: "raw", text: '{"current":1,"pageSize":10}' }
  }))
  expect(curl).toBe([
    "curl 'https://gzyc-api.gba-itp.com/api/distinguish/talents/query'",
    "  -H 'accept: application/json, text/plain, */*'",
    "  -H 'content-type: application/json;charset=UTF-8'",
    "  -H 'x-tenant-id: T20260101000001'",
    "  --data-raw '{\"current\":1,\"pageSize\":10}'"
  ].join(" \\\n"))
  expect(curl).not.toContain("--location")
  expect(curl).not.toContain("-X ")
})

it("adds -X only when the method is not implied, and escapes single quotes", () => {
  expect(generateSnippet("curl", request({}))).toBe("curl 'https://api.test/x'")
  expect(generateSnippet("curl", request({ method: "DELETE" }))).toContain("-X DELETE")
  expect(generateSnippet("curl", request({ method: "PUT", body: { type: "raw", text: "it's" } }))).toContain("-X PUT")
  expect(generateSnippet("curl", request({ method: "POST", body: { type: "raw", text: "it's" } }))).toContain("--data-raw 'it'\\''s'")
  expect(generateSnippet("curl", request({ method: "HEAD" }))).toContain("-I")
  expect(generateSnippet("curl", request({ method: "POST", body: { type: "urlencoded", fields: [["a b", "1&2"]] } }))).toContain("--data-raw 'a%20b=1%262'")
})
