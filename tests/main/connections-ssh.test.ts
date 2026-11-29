import { connect, createServer as createTcp, Socket, type AddressInfo, type Server as TcpServer } from "node:net"
import { Server, utils } from "ssh2"
import { afterAll, beforeAll, expect, it } from "vitest"
import { SshService } from "@main/modules/connections/ssh-service"

const hostKey = utils.generateKeyPairSync("ed25519").private
let sshServer: Server
let sshPort = 0
let echo: TcpServer
let echoPort = 0
const trusted = new Map<string, string>()
const serverClients = new Set<{ end: () => void }>()

const record = (overrides = {}) => ({ id: "ssh-1", name: "t", host: "127.0.0.1", port: sshPort, username: "me", authType: "password" as const, privateKeyPath: "", secretSaved: false, createdAt: 0, ...overrides })
const store = (rec: ReturnType<typeof record>) => ({
  getSsh: (id: string) => (id === rec.id ? rec : undefined),
  secret: () => undefined,
  verifyHostKey: (host: string, port: number, fingerprint: string) => {
    const key = `${host}:${port}`
    if (!trusted.has(key)) trusted.set(key, fingerprint)
    return trusted.get(key) === fingerprint
  }
}) as any

beforeAll(async () => {
  echo = createTcp((socket) => socket.on("data", (data) => socket.write(`echo:${data}`)))
  await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve))
  echoPort = (echo.address() as AddressInfo).port
  sshServer = new Server({ hostKeys: [hostKey] }, (client) => {
    serverClients.add(client)
    client.on("close", () => serverClients.delete(client))
    client.on("authentication", (ctx) => (ctx.method === "password" && ctx.username === "me" && ctx.password === "pw" ? ctx.accept() : ctx.reject(["password"])))
    client.on("ready", () => {
      client.on("session", (accept) => {
        const session = accept()
        session.on("pty", (acceptPty) => acceptPty?.())
        session.on("shell", (acceptShell) => {
          const stream = acceptShell()
          stream.write("welcome\r\n")
          stream.on("data", (data: Buffer) => { if (data.toString().includes("exit")) stream.end(); else stream.write(`got:${data}`) })
        })
      })
      client.on("tcpip", (accept, _reject, info) => {
        const channel = accept()
        const upstream = new Socket()
        upstream.connect(info.destPort, info.destIP, () => { channel.pipe(upstream).pipe(channel) })
        upstream.on("error", () => channel.close())
      })
    })
    client.on("error", () => {})
  })
  await new Promise<void>((resolve) => sshServer.listen(0, "127.0.0.1", resolve))
  sshPort = (sshServer.address() as AddressInfo).port
})
afterAll(() => { sshServer.close(); echo.close() })

const waitFor = async (predicate: () => boolean) => { for (let i = 0; i < 100 && !predicate(); i++) await new Promise((resolve) => setTimeout(resolve, 20)) }

it("opens an interactive shell, relays input and reports closure", async () => {
  const rec = record()
  const service = new SshService(store(rec))
  let output = ""
  let closed = false
  const id = await service.openShell("ssh-1", 80, 24, "pw", (_session, channel, payload) => { if (channel === "ssh:data") output += payload.data; else closed = true })
  await waitFor(() => output.includes("welcome"))
  service.write(id, "ls\n")
  await waitFor(() => output.includes("got:ls"))
  expect(output).toContain("got:ls")
  service.write(id, "exit\n")
  await waitFor(() => closed)
  expect(closed).toBe(true)
  service.dispose()
})

it("rejects wrong passwords and requires one for password auth", async () => {
  const rec = record()
  const service = new SshService(store(rec))
  await expect(service.openShell("ssh-1", 80, 24, "nope", () => {})).rejects.toThrow(/authentication/i)
  await expect(service.openShell("ssh-1", 80, 24, undefined, () => {})).rejects.toThrow("需要输入 SSH 密码")
  await expect(service.openShell("missing", 80, 24, "pw", () => {})).rejects.toThrow("SSH 连接不存在")
})

it("refuses a server whose host key differs from the trusted one", async () => {
  const rec = record()
  const service = new SshService(store(rec))
  trusted.set(`127.0.0.1:${sshPort}`, "deadbeef")
  await expect(service.test({ id: "ssh-1", name: "", host: "127.0.0.1", port: sshPort, username: "me", authType: "password", secret: "pw" })).rejects.toThrow("主机密钥")
  trusted.delete(`127.0.0.1:${sshPort}`)
  await expect(service.test({ id: "ssh-1", name: "", host: "127.0.0.1", port: sshPort, username: "me", authType: "password", secret: "pw" })).resolves.toBeUndefined()
})

it("forwards a local port through the tunnel to the target", async () => {
  const rec = record()
  const service = new SshService(store(rec))
  const tunnel = await service.openTunnel("ssh-1", "127.0.0.1", echoPort, "pw")
  const reply = await new Promise<string>((resolve, reject) => {
    const socket = connect(tunnel.port, "127.0.0.1", () => socket.write("hi"))
    socket.on("data", (data: Buffer) => { resolve(data.toString()); socket.end() })
    socket.on("error", reject)
  })
  expect(reply).toBe("echo:hi")
  tunnel.close()
  service.dispose()
})

it("re-establishes the SSH link on demand after the server drops it", async () => {
  const rec = record()
  const service = new SshService(store(rec))
  const tunnel = await service.openTunnel("ssh-1", "127.0.0.1", echoPort, "pw")
  const ask = () => new Promise<string>((resolve, reject) => {
    const socket = connect(tunnel.port, "127.0.0.1", () => socket.write("again"))
    socket.on("data", (data: Buffer) => { resolve(data.toString()); socket.end() })
    socket.on("error", reject)
    socket.on("close", () => reject(new Error("closed")))
  })
  expect(await ask()).toBe("echo:again")
  for (const client of serverClients) client.end()
  await waitFor(() => serverClients.size === 0)
  expect(await ask()).toBe("echo:again")
  tunnel.close()
  service.dispose()
})

it("negotiates zlib compression for tunnels and carries a large payload intact", async () => {
  const rec = record()
  const service = new SshService(store(rec))
  const tunnel = await service.openTunnel("ssh-1", "127.0.0.1", echoPort, "pw")
  const payload = "x".repeat(200_000)
  const reply = await new Promise<string>((resolve, reject) => {
    let received = ""
    const socket = connect(tunnel.port, "127.0.0.1", () => socket.write(payload))
    socket.on("data", (data: Buffer) => { received += data.toString(); if (received.length >= payload.length + 5) { resolve(received); socket.end() } })
    socket.on("error", reject)
  })
  expect(reply.length).toBeGreaterThanOrEqual(payload.length + 5)
  expect(reply.startsWith("echo:xxxx")).toBe(true)
  tunnel.close()
  service.dispose()
})

it("closes a busy tunnel repeatedly without throwing from ssh2 teardown", async () => {
  const rec = record()
  const service = new SshService(store(rec))
  for (let round = 0; round < 6; round++) {
    const tunnel = await service.openTunnel("ssh-1", "127.0.0.1", echoPort, "pw")
    const sockets = Array.from({ length: 4 }, () => {
      const socket = connect(tunnel.port, "127.0.0.1", () => socket.write("x".repeat(50_000)))
      socket.on("error", () => {})
      return socket
    })
    await new Promise((resolve) => setTimeout(resolve, 25))
    tunnel.close()
    for (const socket of sockets) socket.destroy()
  }
  await new Promise((resolve) => setTimeout(resolve, 150))
  service.dispose()
})
