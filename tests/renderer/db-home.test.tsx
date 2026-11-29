import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { DbHome } from "@/pages/debug/database/db-home"
import type { DbConnectionRecord, SshConnectionRecord } from "@vessel/type"
afterEach(cleanup)
vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))

const base = { ssl: false, secretSaved: true, createdAt: 0, filePath: "", database: "app", username: "u", sshId: "" }
const pg = { ...base, id: "a", name: "生产库", type: "postgresql", host: "10.0.0.1", port: 5432, sshId: "s1" } as DbConnectionRecord
const lite = { ...base, id: "b", name: "本地", type: "sqlite", host: "", port: 0, filePath: "/tmp/x.db", secretSaved: false } as DbConnectionRecord
const ssh = [{ id: "s1", name: "阿里云服务器" }] as SshConnectionRecord[]
const props = { sessions: {}, connectingId: "", sshList: ssh, onConnect: vi.fn(), onNew: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() }

it("introduces the tool and offers the first connection when nothing is saved", () => {
  const onNew = vi.fn()
  render(<DbHome {...props} connections={[]} onNew={onNew} />)
  expect(screen.getByText("连接你的第一个数据库")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /新建数据库连接/ }))
  expect(onNew).toHaveBeenCalledOnce()
})

it("shows one card per connection with type, target and tunnel, and connects, edits or deletes from it", () => {
  const onConnect = vi.fn(), onEdit = vi.fn(), onDelete = vi.fn()
  render(<DbHome {...props} connections={[pg, lite]} sessions={{ a: {} }} onConnect={onConnect} onEdit={onEdit} onDelete={onDelete} />)
  expect(screen.getByText("u@10.0.0.1:5432 / app")).toBeTruthy()
  expect(screen.getByText("/tmp/x.db")).toBeTruthy()
  expect(screen.getByText("阿里云服务器")).toBeTruthy()
  expect(screen.getAllByLabelText("已连接")).toHaveLength(1)
  fireEvent.click(screen.getByRole("button", { name: "连接 生产库" }))
  expect(onConnect).toHaveBeenCalledWith(pg)
  fireEvent.click(screen.getAllByRole("button", { name: "编辑" })[1])
  expect(onEdit).toHaveBeenCalledWith(lite)
  fireEvent.click(screen.getAllByRole("button", { name: "删除" })[0])
  expect(onDelete).toHaveBeenCalledWith(pg)
  expect(onConnect).toHaveBeenCalledOnce()
})
