import { expect, it } from "vitest"
import { destructiveReason } from "@/pages/debug/database/sql-safety"

it("flags statements that can destroy data and ignores safe ones", () => {
  expect(destructiveReason("select * from users")).toBeUndefined()
  expect(destructiveReason("delete from users where id = 1")).toBeUndefined()
  expect(destructiveReason("update users set a = 1 where id = 2; select 1")).toBeUndefined()
  expect(destructiveReason("DROP TABLE users")).toMatch(/DROP/)
  expect(destructiveReason("truncate users")).toMatch(/TRUNCATE/)
  expect(destructiveReason("delete from users")).toMatch(/没有 WHERE/)
  expect(destructiveReason("select 1; update users set a = 1")).toMatch(/UPDATE/)
  expect(destructiveReason("alter table t drop column c")).toMatch(/ALTER TABLE/)
})

it("ignores keywords inside comments and string literals", () => {
  expect(destructiveReason("select 'drop table x; delete from y'")).toBeUndefined()
  expect(destructiveReason("-- delete from users\nselect 1")).toBeUndefined()
  expect(destructiveReason("/* drop table x */ select 1")).toBeUndefined()
})
