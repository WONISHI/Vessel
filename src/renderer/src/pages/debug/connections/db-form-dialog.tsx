import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/sonner"
import type { DbConnectionInput, DbConnectionRecord, DbType, SshConnectionRecord } from "@vessel/type"
import { Database, LoaderCircle } from "lucide-react"
import { useState } from "react"
import { connectionError } from "./error-text"
import { Field } from "./form-field"
import { SecretDialog } from "./secret-dialog"
import { useSecretPrompt } from "./use-secret-prompt"

const fieldClass = "h-9 text-xs"
const DEFAULT_PORT: Record<DbType, number> = { postgresql: 5432, mysql: 3306, sqlite: 0 }
const NO_SSH = "__none__"

/** Create/edit dialog for a saved database connection. */
export function DbFormDialog({ record, sshList, onClose, onSaved }: { record: DbConnectionRecord | null; sshList: SshConnectionRecord[]; onClose: () => void; onSaved: (list: DbConnectionRecord[], saved: string) => void }) {
  const [type, setType] = useState<DbType>(record?.type ?? "postgresql")
  const [name, setName] = useState(record?.name ?? "")
  const [host, setHost] = useState(record?.host ?? "")
  const [port, setPort] = useState(record?.port || DEFAULT_PORT[record?.type ?? "postgresql"])
  const [database, setDatabase] = useState(record?.database ?? "")
  const [username, setUsername] = useState(record?.username ?? "")
  const [filePath, setFilePath] = useState(record?.filePath ?? "")
  const [secret, setSecret] = useState("")
  const [saveSecret, setSaveSecret] = useState(record ? record.secretSaved : true)
  const [ssl, setSsl] = useState(record?.ssl ?? false)
  const [sshId, setSshId] = useState(record?.sshId ?? "")
  const [busy, setBusy] = useState<"" | "test" | "save">("")
  const prompt = useSecretPrompt()
  const sqlite = type === "sqlite"

  const input = (): DbConnectionInput => ({ id: record?.id, name, type, host, port, database, username, filePath, ssl, sshId, secret: secret || undefined, saveSecret })
  const changeType = (next: DbType) => {
    setPort((current) => (current === DEFAULT_PORT[type] ? DEFAULT_PORT[next] : current))
    setType(next)
  }
  const run = async (kind: "test" | "save") => {
    if (busy) return
    setBusy(kind)
    try {
      if (kind === "test") {
        const ssh = sshList.find((item) => item.id === sshId)
        let sshSecret: string | undefined
        if (ssh && !sqlite && ssh.authType === "password" && !ssh.secretSaved) {
          const answer = await prompt.ask("SSH 密码", `通过 SSH 隧道 ${ssh.name} 连接，请输入 SSH 密码。`)
          if (answer === null) return
          sshSecret = answer
        }
        await window.electronAPI.connections.testDb(input(), { sshSecret })
        toast.success("连接成功")
      } else {
        const list = await window.electronAPI.connections.saveDb(input())
        onSaved(list, record?.id ?? list[list.length - 1]?.id ?? "")
        onClose()
      }
    } catch (error) {
      toast.error(connectionError(error))
    } finally {
      setBusy("")
    }
  }

  return (
    <>
      <SecretDialog request={prompt.request} onResolve={prompt.settle} />
      <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
        <DialogContent className="max-w-lg">
          <form onSubmit={(event) => { event.preventDefault(); void run("save") }}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base"><Database className="size-4 text-green-600" />{record ? "编辑数据库连接" : "新建数据库连接"}</DialogTitle>
              <DialogDescription>密码使用系统钥匙串加密保存，不会出现在界面中。</DialogDescription>
            </DialogHeader>
            <div className="my-4 grid grid-cols-6 gap-3">
              <Field label="数据库类型" className="col-span-3">
                <Select value={type} onValueChange={(value) => { if (value === "postgresql" || value === "mysql" || value === "sqlite") changeType(value) }}>
                  <SelectTrigger aria-label="数据库类型" className={fieldClass}><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="postgresql">PostgreSQL</SelectItem><SelectItem value="mysql">MySQL / MariaDB</SelectItem><SelectItem value="sqlite">SQLite</SelectItem></SelectContent>
                </Select>
              </Field>
              <Field label="连接名称" className="col-span-3"><Input className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} placeholder="例如 生产库" /></Field>
              {sqlite ? (
                <Field label="数据库文件" className="col-span-6">
                  <div className="flex gap-2">
                    <Input readOnly className={`${fieldClass} flex-1`} value={filePath} placeholder="选择 .db / .sqlite 文件" />
                    <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => void window.electronAPI.connections.pickDbFile().then((path) => { if (path) setFilePath(path) })}>选择</Button>
                  </div>
                </Field>
              ) : (
                <>
                  <Field label="主机地址" className="col-span-4"><Input required className={fieldClass} value={host} onChange={(event) => setHost(event.target.value)} placeholder="localhost" /></Field>
                  <Field label="端口" className="col-span-2"><Input required type="number" min={1} max={65535} className={fieldClass} value={port} onChange={(event) => setPort(Number(event.target.value))} /></Field>
                  <Field label="用户名" className="col-span-3"><Input autoComplete="off" className={fieldClass} value={username} onChange={(event) => setUsername(event.target.value)} /></Field>
                  <Field label="密码" className="col-span-3"><Input type="password" autoComplete="new-password" className={fieldClass} value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={record?.secretSaved ? "已保存，留空保持不变" : ""} /></Field>
                  <Field label="默认数据库（可留空）" className="col-span-6"><Input className={fieldClass} value={database} onChange={(event) => setDatabase(event.target.value)} /></Field>
                  <Field label="SSH 隧道" className="col-span-6">
                    <Select value={sshId || NO_SSH} onValueChange={(value) => { if (value) setSshId(value === NO_SSH ? "" : value) }}>
                      <SelectTrigger aria-label="SSH 隧道" className={fieldClass}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_SSH}>不使用（直连）</SelectItem>
                        {sshList.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}（{item.username}@{item.host}）</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                  <label className="col-span-3 flex items-center gap-2 text-xs"><Checkbox checked={ssl} onCheckedChange={(value) => setSsl(value === true)} />使用 SSL 加密连接</label>
                  <label className="col-span-3 flex items-center gap-2 text-xs"><Checkbox checked={saveSecret} onCheckedChange={(value) => setSaveSecret(value === true)} />保存密码到系统钥匙串</label>
                </>
              )}
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" disabled={!!busy || (sqlite ? !filePath : !host.trim())} onClick={() => void run("test")}>{busy === "test" && <LoaderCircle className="size-3.5 animate-spin" />}测试连接</Button>
              <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={onClose}>取消</Button>
              <Button type="submit" size="sm" disabled={!!busy} className="bg-green-600 text-white hover:bg-green-700">{busy === "save" && <LoaderCircle className="size-3.5 animate-spin" />}保存</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
