import { useEffect, useRef } from "react"
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import { followAppTheme, TERMINAL_OPTIONS } from "@/lib/terminal-theme"
import "@xterm/xterm/css/xterm.css"

/** Host for commands that the original extension runs in VS Code's terminal. */
export function OriginalGraphTerminal({ root, command }: { root: string; command?: string[] | null }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let disposed = false, session: string | undefined
    const terminal = new Terminal(TERMINAL_OPTIONS), fit = new FitAddon()
    terminal.loadAddon(fit); terminal.open(host.current!); fit.fit()
    const stopTheme = followAppTheme(terminal)
    const pending = new Map<string, string[]>()
    const off = window.electronAPI.onTerminalData((id, data) => {
      if (id === session) terminal.write(data)
      else if (!session) pending.set(id, [...(pending.get(id) ?? []), data])
    })
    const input = terminal.onData(data => { if (session) void window.electronAPI.terminalWrite(session, data) })
    const resize = new ResizeObserver(() => { if (disposed) return; fit.fit(); if (session) void window.electronAPI.terminalResize(session, terminal.cols, terminal.rows) })
    resize.observe(host.current!)
    void window.electronAPI.terminalStart(root, root, terminal.cols, terminal.rows).then(async result => {
      if (disposed) { await window.electronAPI.terminalClose(result.id); return }
      session = result.id; pending.get(session)?.forEach(data => terminal.write(data)); pending.clear()
      if (command?.length) {
        const quote = (arg: string) => navigator.platform.includes("Win") ? `'${arg.replace(/'/g, "''")}'` : `'${arg.replace(/'/g, "'\\''")}'`
        await window.electronAPI.terminalWrite(session, `git ${command.map(quote).join(" ")}\r`)
      }
      terminal.focus()
    }).catch(error => { if (!disposed) terminal.writeln(String(error)) })
    return () => { disposed = true; off(); input.dispose(); resize.disconnect(); stopTheme(); if (session) void window.electronAPI.terminalClose(session); terminal.dispose() }
  }, [root, command])
  return <div ref={host} className="h-full min-h-0 w-full" />
}
