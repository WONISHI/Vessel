import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { afterEach, beforeEach, expect, it } from "vitest"
import { DbService } from "@main/modules/connections/db-service"

let dir = ""
let service: DbService
let sessionId = ""

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "vessel-db-"))
  const file = join(dir, "test.db")
  const db = new Database(file)
  db.exec("create table users (id integer primary key, name text, age integer); create table log (msg text);")
  const insert = db.prepare("insert into users (name, age) values (?, ?)")
  for (let i = 1; i <= 5; i++) insert.run(`user${i}`, 20 + i)
  db.prepare("insert into log (msg) values ('a')").run()
  db.close()
  const record = { id: "db-1", name: "t", type: "sqlite", host: "", port: 0, database: "", username: "", filePath: file, ssl: false, sshId: "", secretSaved: false, createdAt: 0 }
  service = new DbService({ getDb: () => record, secret: () => undefined } as any, {} as any)
  sessionId = (await service.connect("db-1", {})).sessionId
})
afterEach(async () => { await service.dispose(); rmSync(dir, { recursive: true, force: true }) })

it("lists tables and columns with primary keys", async () => {
  expect((await service.listTables(sessionId)).map((table) => table.name)).toEqual(["log", "users"])
  const columns = await service.columns(sessionId, { table: "users" })
  expect(columns.map((column) => [column.name, column.primaryKey])).toEqual([["id", true], ["name", false], ["age", false]])
})

it("runs queries and reports row counts, affected rows and syntax errors", async () => {
  const select = await service.query(sessionId, "select id, name from users order by id")
  expect(select.columns.map((column) => column.name)).toEqual(["id", "name"])
  expect(select.rowCount).toBe(5)
  expect(select.rows[0]).toEqual([1, "user1"])
  expect((await service.query(sessionId, "update users set age = 1 where id = 1")).affectedRows).toBe(1)
  await expect(service.query(sessionId, "selec nope")).rejects.toThrow(/syntax error/i)
  await expect(service.query(sessionId, "   ")).rejects.toThrow("请输入 SQL")
})

it("pages table data ordered by primary key", async () => {
  const first = await service.tablePage(sessionId, { table: "users" }, 2, 0)
  expect(first.rows.map((row) => row[0])).toEqual([1, 2])
  expect(first.hasMore).toBe(true)
  expect(first.primaryKeys).toEqual(["id"])
  const last = await service.tablePage(sessionId, { table: "users" }, 2, 4)
  expect(last.rows.map((row) => row[0])).toEqual([5])
  expect(last.hasMore).toBe(false)
})

it("updates and deletes rows by primary key, and refuses tables without one", async () => {
  expect(await service.updateRow(sessionId, { table: "users" }, ["id"], [2], { name: "renamed" })).toBe(1)
  expect((await service.query(sessionId, "select name from users where id = 2")).rows[0][0]).toBe("renamed")
  await expect(service.updateRow(sessionId, { table: "users" }, ["id"], [2], { nope: "x" })).rejects.toThrow("没有可保存的修改")
  expect(await service.deleteRows(sessionId, { table: "users" }, ["id"], [[1], [3]])).toBe(2)
  expect((await service.query(sessionId, "select count(*) from users")).rows[0][0]).toBe(3)
  await expect(service.deleteRows(sessionId, { table: "log" }, ["msg"], [["a"]])).rejects.toThrow("没有主键")
  await expect(service.deleteRows(sessionId, { table: "users" }, ["name"], [["user2"]])).rejects.toThrow("没有主键")
})

it("rejects calls on a disconnected session", async () => {
  await service.disconnect(sessionId)
  await expect(service.query(sessionId, "select 1")).rejects.toThrow("数据库连接已断开")
})
