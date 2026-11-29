import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import type { SshConnectionRecord } from "@vessel/type"
import { useEffect, useRef } from "react"
import { followAppTheme, TERMINAL_OPTIONS } from "@/lib/terminal-theme"
import { connectionError } from "../connections/error-text"

export type SshTabStatus = "connecting" | "connected" | "closed" | "failed"

/** One interactive remote shell; mounted for the lifetime of its tab so output and scrollback survive tab switches. */
export function SshTerminal({ record, secret, active, askPassphrase, onStatus }: { record: SshConnectionRecord; secret?: string; active: boolean; askPassphrase: () => Promise<string | null>; onStatus: (status: SshTabStatus) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const callbacks = useRef({ askPassphrase, onStatus })
  useEffect(() => { callbacks.current = { askPassphrase, onStatus } })

  useEffect(() => {
    const element = host.current
    if (!element) return
    const api = window.electronAPI.connections
    const terminal = new Terminal({ ...TERMINAL_OPTIONS })
    const stopThemeFollow = followAppTheme(terminal, (background) => { element.style.backgroundColor = background })
    const fit = new FitAddon()
    fitRef.current = fit
    terminal.loadAddon(fit)
    terminal.open(element)
    const safeFit = () => { if (element.clientWidth > 0 && element.clientHeight > 0) { try { fit.fit() } catch { /* Terminal not measurable yet. */ } } }
    safeFit()

    let sessionId: string | undefined
    let disposed = false
    const pending = new Map<string, string[]>()
    const offData = api.onSshData(({ sessionId: id, data }) => {
      if (id === sessionId) terminal.write(data)
      else if (!sessionId) pending.set(id, [...(pending.get(id) ?? []), data])
    })
    const offClose = api.onSshClose(({ sessionId: id, reason }) => {
      if (id !== sessionId) return
      terminal.write(`\r\n\x1b[33m[连接已关闭${reason ? `：${reason}` : ""}]\x1b[0m\r\n`)
      sessionId = undefined
      callbacks.current.onStatus("closed")
    })
    const input = terminal.onData((data) => { if (sessionId) void api.writeSsh(sessionId, data).catch(() => {}) })
    let frame = 0
    const resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        safeFit()
        if (sessionId) void api.resizeSsh(sessionId, terminal.cols, terminal.rows).catch(() => {})
      })
    })
    resizeObserver.observe(element)

    const open = async (password: string | undefined, retried: boolean): Promise<void> => {
      callbacks.current.onStatus("connecting")
      terminal.write(`正在连接 ${record.username}@${record.host}:${record.port} …\r\n`)
      try {
        const id = await api.openSsh(record.id, terminal.cols, terminal.rows, password)
        if (disposed) { void api.closeSsh(id).catch(() => {}); return }
        sessionId = id
        for (const chunk of pending.get(id) ?? []) terminal.write(chunk)
        pending.clear()
        callbacks.current.onStatus("connected")
        terminal.focus()
      } catch (error) {
        if (disposed) return
        const message = connectionError(error)
        if (!retried && /passphrase/i.test(message)) {
          const answer = await callbacks.current.askPassphrase()
          if (answer !== null && !disposed) return open(answer, true)
        }
        terminal.write(`\x1b[31m连接失败：${message}\x1b[0m\r\n`)
        callbacks.current.onStatus("failed")
      }
    }
    void open(secret, false)

    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      stopThemeFollow()
      offData()
      offClose()
      input.dispose()
      if (sessionId) void api.closeSsh(sessionId).catch(() => {})
      terminal.dispose()
      fitRef.current = null
    }
    // The terminal owns one connection attempt; a reconnect remounts it with a new key.
  }, [])

  useEffect(() => {
    if (!active) return
    const frame = requestAnimationFrame(() => { try { fitRef.current?.fit() } catch { /* Hidden. */ } })
    return () => cancelAnimationFrame(frame)
  }, [active])

  return <div ref={host} className="h-full w-full overflow-hidden [&_.xterm]:px-4 [&_.xterm]:py-3 [&_.xterm-viewport]:!bg-transparent" />
}
