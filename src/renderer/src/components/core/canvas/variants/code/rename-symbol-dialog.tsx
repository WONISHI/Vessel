import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useState } from "react"
import type { RenameSymbol } from "./project-language-providers"

export function RenameSymbolDialog({ symbol, onClose }: { symbol: RenameSymbol; onClose: () => void }) {
  const [name, setName] = useState(symbol.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const submit = async () => {
    if (busy || !name.trim() || name.trim() === symbol.name) return
    setBusy(true)
    setError("")
    try { await symbol.apply(name.trim()); onClose() }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent showCloseButton={!busy} className="max-w-sm">
        <DialogHeader>
          <DialogTitle>重命名符号</DialogTitle>
          <DialogDescription>更新项目内此符号的声明和引用。</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit() }}>
          <Input aria-label="新符号名" value={name} disabled={busy} onFocus={event => event.currentTarget.select()} onChange={event => setName(event.target.value)} />
          {error && <p role="alert" className="break-words text-xs text-red-600 dark:text-red-400">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
            <Button type="submit" disabled={busy || !name.trim() || name.trim() === symbol.name}>{busy ? "正在重命名…" : "重命名"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
