import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { KeyRound } from "lucide-react"
import { useState } from "react"
import type { SecretRequest } from "./use-secret-prompt"

/** Asks for a password that is not saved in the keychain. */
export function SecretDialog({ request, onResolve }: { request: SecretRequest | null; onResolve: (secret: string | null) => void }) {
  const [value, setValue] = useState("")
  return (
    <Dialog open={!!request} onOpenChange={(open) => { if (!open) { setValue(""); onResolve(null) } }}>
      <DialogContent className="max-w-sm">
        <form onSubmit={(event) => { event.preventDefault(); const secret = value; setValue(""); onResolve(secret) }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base"><KeyRound className="size-4 text-green-600" />{request?.title}</DialogTitle>
            <DialogDescription>{request?.description}</DialogDescription>
          </DialogHeader>
          <Input autoFocus type="password" autoComplete="off" aria-label="密码" className="my-4 h-9" value={value} onChange={(event) => setValue(event.target.value)} />
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => { setValue(""); onResolve(null) }}>取消</Button>
            <Button type="submit" size="sm" className="bg-green-600 text-white hover:bg-green-700">连接</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
