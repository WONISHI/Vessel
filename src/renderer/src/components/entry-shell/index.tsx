import Logo from "@/assets/logo.png"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import "@/pages/settings/settings.css"

/** Shared frame of the full-screen entry pages (welcome, login): brand, soft backdrop, one centered card, feature chips. */
export function EntryShell({ tagline, chips, children, width = 440 }: { tagline: string; chips?: { icon: LucideIcon; text: string }[]; children: ReactNode; width?: number }) {
  return (
    <ScrollArea className="vessel-settings h-dvh w-full bg-background text-foreground" data-entry-shell>
      <main style={{ minHeight: "calc(100dvh - var(--app-titlebar-height, 0px))" }} className="relative flex w-full flex-col items-center justify-center overflow-hidden px-6 py-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_45%_at_15%_0%,rgba(22,163,74,.10),transparent),radial-gradient(45%_40%_at_95%_100%,rgba(16,185,129,.08),transparent)] dark:bg-[radial-gradient(55%_45%_at_15%_0%,rgba(74,222,128,.10),transparent),radial-gradient(45%_40%_at_95%_100%,rgba(16,185,129,.08),transparent)]" />
        <div className="relative w-full" style={{ maxWidth: width }}>
          <header className="mb-7 flex flex-col items-center text-center">
            <span className="mb-4 grid size-14 place-items-center rounded-2xl bg-card shadow-sm ring-1 ring-stone-200 dark:ring-white/10">
              <img src={Logo} alt="Vessel" className="size-8 object-contain dark:brightness-0 dark:invert" />
            </span>
            <h1 className="text-xl font-semibold tracking-tight">Vessel</h1>
            <p className="mt-1 text-xs text-muted-foreground">{tagline}</p>
          </header>
          <div className="rounded-2xl border bg-card p-7 shadow-[0_12px_40px_-14px_rgba(0,0,0,.14)]">{children}</div>
          {chips && chips.length > 0 && (
            <ul className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {chips.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-1.5 rounded-full border bg-card/70 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur"><Icon className="size-3.5 text-green-600" />{text}</li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </ScrollArea>
  )
}
