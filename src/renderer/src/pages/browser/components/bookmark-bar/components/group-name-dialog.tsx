import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { FolderPlus } from "lucide-react"
import { useContext, useState } from "react"
import { siteAccentStyle } from "@/pages/browser/favicon-color"
import { BrowserSiteColorContext } from "../../browser-site-color-context"
import { MAX_GROUP_NAME } from "./bookmark-layout"

/** Name prompt for creating or renaming a bookmark group (window.prompt does not work in Electron). */
export function GroupNameDialog({ title, initial = "", confirmText, onClose, onSubmit }: { title: string; initial?: string; confirmText: string; onClose: () => void; onSubmit: (name: string) => void }) {
  const color = useContext(BrowserSiteColorContext)
  const [name, setName] = useState(initial)
  const submit = () => { const value = name.trim(); if (value) { onSubmit(value); onClose() } }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent data-browser-sheet="" style={siteAccentStyle(color)} className="z-[520] max-w-sm gap-3" onKeyDown={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm"><FolderPlus className="size-4 text-green-600" />{title}</DialogTitle>
          <DialogDescription className="sr-only">输入书签分组的名称。</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); submit() }}>
          <Input autoFocus aria-label="分组名称" value={name} maxLength={MAX_GROUP_NAME} onChange={(event) => setName(event.target.value)} placeholder="分组名称" className="h-9 text-xs" />
        </form>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>取消</Button>
          <Button type="button" size="sm" disabled={!name.trim()} onClick={submit}>{confirmText}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
