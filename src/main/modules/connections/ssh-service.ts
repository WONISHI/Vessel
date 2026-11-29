import type { SshConnectionInput, SshConnectionRecord } from "@vessel/type/connections"
import { readFile } from "node:fs/promises"
import { createServer, type AddressInfo, type Socket } from "node:net"
import { Client, type ClientChannel, type ConnectConfig } from "ssh2"
import type { ConnectionStore } from "./store"

export interface SshTunnel {
  port: number
  close: () => void
}

type Emit = (sessionId: string, channel: "ssh:data" | "ssh:close", payload: { data?: string; reason?: string }) => void

const HOST_KEY_CHANGED = "服务器主机密钥与上次记录不一致，可能存在中间人攻击。若服务器确实重装过，请在连接菜单中选择“重置主机密钥”后重试。"

/**
 * Two-way copy between a local socket and an SSH channel. ssh2 can throw synchronously from `end()`/`destroy()` once its
 * connection is gone (compression state already released), so every teardown is guarded and runs at most once.
 */
function bridge(socket: Socket, stream: ClientChannel): () => void {
  let done = false
  const finish = () => {
    if (done) return
    done = true
    try { socket.destroy() } catch { /* Already closed. */ }
    try { stream.destroy() } catch { /* The channel is already gone. */ }
  }
  const forward = (from: Socket | ClientChannel, to: Socket | ClientChannel) => {
    from.on("data", (chunk: Buffer) => {
      try {
        if (!to.write(chunk)) { from.pause(); to.once("drain", () => from.resume()) }
      } catch { finish() }
    })
  }
  forward(socket, stream)
  forward(stream, socket)
  socket.on("end", () => { try { stream.end() } catch { finish() } })
  stream.on("end", () => { try { socket.end() } catch { finish() } })
  for (const side of [socket, stream]) { side.on("error", finish); side.on("close", finish) }
  return finish
}

/** SSH shells and port-forwarding tunnels (used by the terminal and by database connections). */
export class SshService {
  private sessions = new Map<string, { client: Client; stream: ClientChannel }>()
  private tunnels = new Set<SshTunnel>()

  constructor(private store: ConnectionStore) {}

  private async config(record: SshConnectionRecord, secret: string | undefined, onReject: () => void, compress: boolean): Promise<ConnectConfig> {
    const config: ConnectConfig = {
      host: record.host, port: record.port, username: record.username, readyTimeout: 15000, keepaliveInterval: 15000,
      hostHash: "sha256",
      // Tunnels carry bulky, highly compressible JSON/SQL; terminals stay uncompressed for latency.
      ...(compress ? { algorithms: { compress: ["zlib@openssh.com", "zlib", "none"] as ("zlib@openssh.com" | "zlib" | "none")[] } } : {}),
      hostVerifier: (fingerprint: string) => {
        const trusted = this.store.verifyHostKey(record.host, record.port, fingerprint)
        if (!trusted) onReject()
        return trusted
      }
    }
    if (record.authType === "privateKey") {
      try { config.privateKey = await readFile(record.privateKeyPath) } catch { throw new Error(`无法读取私钥文件：${record.privateKeyPath}`) }
      if (secret) config.passphrase = secret
    } else {
      if (secret === undefined) throw new Error("需要输入 SSH 密码")
      config.password = secret
      config.tryKeyboard = true
    }
    return config
  }

  private connect(record: SshConnectionRecord, secret: string | undefined, compress = false): Promise<Client> {
    return new Promise((resolve, reject) => {
      const client = new Client()
      let settled = false
      let hostRejected = false
      const fail = (error: Error) => { if (!settled) { settled = true; client.end(); reject(hostRejected ? new Error(HOST_KEY_CHANGED) : error) } }
      client.on("ready", () => { settled = true; resolve(client) })
      client.on("error", fail)
      client.on("keyboard-interactive", (_name, _instructions, _lang, prompts, finish) => finish(prompts.map(() => secret ?? "")))
      this.config(record, secret, () => { hostRejected = true }, compress).then((config) => { try { client.connect(config) } catch (error) { fail(error as Error) } }, fail)
    })
  }

  private resolveSecret(record: SshConnectionRecord, override?: string) {
    return override ?? this.store.secret(record.id)
  }

  private requireRecord(id: string) {
    const record = this.store.getSsh(id)
    if (!record) throw new Error("SSH 连接不存在")
    return record
  }

  /** Checks that a (possibly unsaved) connection can authenticate. */
  async test(input: SshConnectionInput): Promise<void> {
    const saved = input.id ? this.store.getSsh(input.id) : undefined
    const record: SshConnectionRecord = {
      id: saved?.id ?? "test", name: input.name, host: input.host.trim(), port: input.port || 22, username: input.username.trim(),
      authType: input.authType, privateKeyPath: input.privateKeyPath ?? "", secretSaved: !!saved?.secretSaved, createdAt: 0
    }
    const client = await this.connect(record, input.secret ?? (saved ? this.store.secret(saved.id) : undefined))
    client.end()
  }

  async openShell(id: string, cols: number, rows: number, secret: string | undefined, emit: Emit): Promise<string> {
    const record = this.requireRecord(id)
    const client = await this.connect(record, this.resolveSecret(record, secret))
    const stream = await new Promise<ClientChannel>((resolve, reject) => {
      client.shell({ term: "xterm-256color", cols: Math.max(2, cols), rows: Math.max(1, rows) }, (error, channel) => (error ? reject(error) : resolve(channel)))
    }).catch((error) => { client.end(); throw error })
    const sessionId = `ssh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    this.sessions.set(sessionId, { client, stream })
    stream.setEncoding("utf8")
    stream.on("data", (data: string) => emit(sessionId, "ssh:data", { data }))
    const closed = (reason?: string) => {
      if (!this.sessions.delete(sessionId)) return
      client.end()
      emit(sessionId, "ssh:close", { reason })
    }
    stream.on("close", () => closed())
    client.on("error", (error) => closed(error.message))
    client.on("close", () => closed("连接已断开"))
    return sessionId
  }

  write(sessionId: string, data: string) { this.sessions.get(sessionId)?.stream.write(data) }
  resize(sessionId: string, cols: number, rows: number) { this.sessions.get(sessionId)?.stream.setWindow(Math.max(1, rows), Math.max(2, cols), 0, 0) }
  close(sessionId: string) {
    const session = this.sessions.get(sessionId)
    if (!session) return
    this.sessions.delete(sessionId)
    session.stream.end()
    session.client.end()
  }

  /** Opens a local port that forwards to `host:port` through the saved SSH connection; the SSH link is re-established on demand if it drops. */
  async openTunnel(sshId: string, host: string, port: number, secret: string | undefined): Promise<SshTunnel> {
    const record = this.requireRecord(sshId)
    let current: Client | undefined = await this.connect(record, this.resolveSecret(record, secret), true)
    let pending: Promise<Client> | undefined
    let closed = false
    const attach = (client: Client) => {
      client.on("error", () => {})
      client.on("close", () => { if (current === client) current = undefined })
      return client
    }
    attach(current)
    const acquire = (): Promise<Client> => {
      if (current) return Promise.resolve(current)
      pending ??= this.connect(record, this.resolveSecret(record, secret), true).then((client) => {
        if (closed) { client.end(); throw new Error("隧道已关闭") }
        current = attach(client)
        return client
      }).finally(() => { pending = undefined })
      return pending
    }
    const bridges = new Set<() => void>()
    const server = createServer((socket) => {
      socket.on("error", () => {})
      acquire().then((client) => {
        if (closed || socket.destroyed) { socket.destroy(); return }
        client.forwardOut("127.0.0.1", socket.remotePort ?? 0, host, port, (error, stream) => {
          if (error) { socket.destroy(); return }
          if (closed || socket.destroyed) { try { stream.destroy() } catch { /* Gone. */ } return }
          const finish = bridge(socket, stream)
          bridges.add(finish)
          socket.on("close", () => bridges.delete(finish))
        })
      }, () => socket.destroy())
    })
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve) }).catch((error) => { current?.end(); throw error })
    const tunnel: SshTunnel = {
      port: (server.address() as AddressInfo).port,
      close: () => {
        closed = true; this.tunnels.delete(tunnel); server.close()
        // Tear channels down while the SSH connection still works, then end it.
        for (const finish of [...bridges]) finish()
        current?.end()
      }
    }
    this.tunnels.add(tunnel)
    return tunnel
  }

  dispose() {
    for (const id of [...this.sessions.keys()]) this.close(id)
    for (const tunnel of [...this.tunnels]) tunnel.close()
  }
}
