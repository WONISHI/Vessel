import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/sonner"
import type { SshAuthType, SshConnectionInput, SshConnectionRecord } from "@vessel/type"
import { LoaderCircle, Terminal } from "lucide-react"
import { useState } from "react"
import { connectionError } from "./error-text"
import { Field } from "./form-field"

const fieldClass = "h-9 text-xs"

/** Create/edit dialog for a saved SSH connection. */
export function SshFormDialog({ record, onClose, onSaved, requiredName }: { record: SshConnectionRecord | null; requiredName?: string; onClose: () => void; onSaved: (list: SshConnectionRecord[], saved: string) => void }) {
  const [name, setName] = useState(record?.name ?? requiredName ?? "")
  const [host, setHost] = useState(record?.host ?? "")
  const [port, setPort] = useState(record?.port ?? 22)
  const [username, setUsername] = useState(record?.username ?? "")
  const [authType, setAuthType] = useState<SshAuthType>(record?.authType ?? "password")
  const [keyPath, setKeyPath] = useState(record?.privateKeyPath ?? "")
  const [secret, setSecret] = useState("")
  const [saveSecret, setSaveSecret] = useState(record ? record.secretSaved : true)
  const [busy, setBusy] = useState<"" | "test" | "save">("")

  const input = (): SshConnectionInput => ({ id: record?.id, name, host, port, username, authType, privateKeyPath: keyPath, secret: secret || undefined, saveSecret: requiredName ? true : saveSecret })
  const run = async (kind: "test" | "save") => {
    if (busy) return
    setBusy(kind)
    try {
      if (kind === "test") {
        await window.electronAPI.connections.testSsh(input())
        toast.success("连接成功")
      } else {
        const list = await window.electronAPI.connections.saveSsh(input())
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
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-w-md">
        <form onSubmit={(event) => { event.preventDefault(); void run("save") }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base"><Terminal className="size-4 text-green-600" />{record ? "编辑 SSH 连接" : "新建 SSH 连接"}</DialogTitle>
            <DialogDescription>密码和私钥口令使用系统钥匙串加密保存，不会出现在界面中。</DialogDescription>
          </DialogHeader>
          <div className="my-4 grid grid-cols-6 gap-3">
            <Field label="连接名称" className="col-span-6"><Input className={fieldClass} value={name} readOnly={!!requiredName} onChange={(event) => setName(event.target.value)} placeholder="例如 生产服务器" /></Field>
            <Field label="主机地址" className="col-span-4"><Input required className={fieldClass} value={host} onChange={(event) => setHost(event.target.value)} placeholder="example.com 或 IP" /></Field>
            <Field label="端口" className="col-span-2"><Input required type="number" min={1} max={65535} className={fieldClass} value={port} onChange={(event) => setPort(Number(event.target.value))} /></Field>
            <Field label="用户名" className="col-span-3"><Input required autoComplete="off" className={fieldClass} value={username} onChange={(event) => setUsername(event.target.value)} /></Field>
            <Field label="认证方式" className="col-span-3">
              <Select value={authType} onValueChange={(value) => { if (value === "password" || value === "privateKey") setAuthType(value) }}>
                <SelectTrigger aria-label="认证方式" className={fieldClass}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="password">密码</SelectItem><SelectItem value="privateKey">私钥</SelectItem></SelectContent>
              </Select>
            </Field>
            {authType === "privateKey" && (
              <Field label="私钥文件" className="col-span-6">
                <div className="flex gap-2">
                  <Input readOnly className={`${fieldClass} flex-1`} value={keyPath} placeholder="选择私钥文件，如 ~/.ssh/id_ed25519" />
                  <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => void window.electronAPI.connections.pickSshKey().then((path) => { if (path) setKeyPath(path) })}>选择</Button>
                </div>
              </Field>
            )}
            <Field label={authType === "password" ? "密码" : "私钥口令（没有可留空）"} className="col-span-6">
              <Input required={!!requiredName && authType === "password" && !record?.secretSaved} type="password" autoComplete="new-password" className={fieldClass} value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={record?.secretSaved ? "已保存，留空保持不变" : ""} />
            </Field>
            <label className="col-span-6 flex items-center gap-2 text-xs"><Checkbox disabled={!!requiredName} checked={saveSecret} onCheckedChange={(value) => setSaveSecret(value === true)} />保存到系统钥匙串（取消则每次连接时输入）</label>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" disabled={!!busy || !host.trim()} onClick={() => void run("test")}>{busy === "test" && <LoaderCircle className="size-3.5 animate-spin" />}测试连接</Button>
            <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={onClose}>取消</Button>
            <Button type="submit" size="sm" disabled={!!busy} className="bg-green-600 text-white hover:bg-green-700">{busy === "save" && <LoaderCircle className="size-3.5 animate-spin" />}保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
