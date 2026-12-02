import { Button } from "@/components/ui/button"
import "@/lib/copy-feedback.css"
import { Copy, Eye, LoaderCircle } from "lucide-react"
import { useEffect, useState } from "react"
import { copyVaultPassword } from "./copy-vault-password"

export function VaultPasswordCopyButton({ id, shown, busy, onHide, onReveal }: {
  id: string
  shown: boolean
  busy: boolean
  onHide: () => void
  onReveal?: () => void
}) {
  const [state, setState] = useState<"idle" | "copying" | "copied">("idle")
  const copied = state === "copied"
  const Icon = state === "copying" ? LoaderCircle : shown || copied || !onReveal ? Copy : Eye
  const label = copied ? "已复制密码" : state === "copying" ? "正在复制密码" : shown || !onReveal ? "复制密码" : "查看密码"

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setState("idle"), 1000)
    return () => clearTimeout(timer)
  }, [copied])

  const activate = async () => {
    if (busy || state !== "idle") return
    if (!shown) {
      onReveal?.()
      return
    }
    setState("copying")
    // Hide immediately, even if the vault is still processing the copy.
    onHide()
    const success = await copyVaultPassword(id)
    setState(success ? "copied" : "idle")
  }

  return <>
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={onReveal ? `size-6 shrink-0 ${state === "idle" ? "hover:!bg-green-600 hover:!text-white [&:hover_svg]:!text-white" : ""}` : "size-7 shrink-0"}
      disabled={state === "idle" && (busy || (!shown && !onReveal))}
      aria-disabled={state !== "idle" || undefined}
      aria-label={label}
      data-title={label}
      data-copy-feedback={copied ? "true" : undefined}
      onClick={() => void activate()}
    >
      <Icon className={`${onReveal ? "size-3.5" : "size-4"} ${state === "copying" ? "motion-safe:animate-spin" : ""}`} />
    </Button>
    <span role="status" className="sr-only">{copied ? "已复制密码" : ""}</span>
  </>
}
