import { describe, expect, it, vi } from "vitest"
import { buildSendOptions, runFlowScript, type FlowDeps } from "@main/modules/api-client/flow-runner"
import type { ApiRequestRecord, ApiResponseData, ApiSendOptions } from "@vessel/type/api-client"

const record = (id: string, partial: Partial<ApiRequestRecord> = {}): ApiRequestRecord => ({
  id, collectionId: null, name: `name-${id}`, method: "GET", url: `https://api.test/${id}`, headers: "[]", params: "[]", bodyType: "none", bodyContent: "", authType: "none", authConfig: "{}", tests: "", updatedAt: 0, ...partial
})
const response = (body: unknown, status = 200): ApiResponseData => ({ status, statusText: "", headers: {}, cookies: [], durationMs: 5, sizeBytes: 0, body: JSON.stringify(body), contentType: "application/json", testResults: [] })

function harness(requests: ApiRequestRecord[], reply: (options: ApiSendOptions) => ApiResponseData | Promise<ApiResponseData> = (options) => response({ url: options.url })) {
  const sent: ApiSendOptions[] = []
  const logs: string[] = []
  const deps: FlowDeps = {
    requests,
    send: async (options) => { sent.push(options); return reply(options) },
    onLog: (level, text) => logs.push(`${level}:${text}`),
    onCall: () => {}
  }
  const run = (code: string, envVariables: Record<string, string> = {}, signal = new AbortController().signal) => runFlowScript(code, { envVariables }, deps, signal)
  return { run, sent, logs }
}

describe("use()", () => {
  it("runs a saved request by id or unique name and hands the parsed data to resolve", async () => {
    const h = harness([record("a"), record("b", { name: "查询" })], (o) => response({ id: 7, from: o.url }))
    const result = await h.run(`use('a').resolve((data, res) => console.log(data.id, res.status)); use('查询').resolve(d => console.log(d.from))`)
    expect(result.ok).toBe(true)
    expect(h.logs).toEqual(["log:7 200", "log:https://api.test/b"])
    expect(result.calls.map((c) => c.requestId)).toEqual(["a", "b"])
  })

  it("chains: a returned request becomes the next step's data, and nothing returned passes the data along", async () => {
    const h = harness([record("a"), record("b")], (o) => response(o.url.endsWith("/a") ? { token: "T1" } : { ok: true, auth: o.headers?.find((x) => x.key === "X-Token")?.value }))
    await h.run(`use('a').resolve(d => use('b').headers({ 'X-Token': d.token })).resolve(d => console.log(JSON.stringify(d))).resolve(d => console.log('again', d.ok))`)
    expect(h.logs).toEqual(['log:{"ok":true,"auth":"T1"}', "log:again true"])
  })

  it("can be awaited and reports unknown requests clearly", async () => {
    const h = harness([record("a")])
    expect((await h.run(`const d = await use('a'); console.log(d.url)`)).ok).toBe(true)
    expect(h.logs).toEqual(["log:https://api.test/a"])
    const missing = await h.run(`await use('nope')`)
    expect(missing.ok).toBe(false)
    expect(missing.error).toContain("找不到接口")
    const ambiguous = await harness([record("a", { name: "同名" }), record("b", { name: "同名" })]).run(`await use('同名')`)
    expect(ambiguous.error).toContain("请改用接口 id")
  })

  it("treats a failing status as a failure that reject() can handle, otherwise it fails the script", async () => {
    const h = harness([record("a")], () => response({ msg: "boom" }, 500))
    const handled = await h.run(`use('a').resolve(() => console.log('no')).reject(e => console.log('caught', e.status))`)
    expect(handled.ok).toBe(true)
    expect(h.logs).toEqual(["log:caught 500"])
    const unhandled = await h.run(`use('a').resolve(() => {})`)
    expect(unhandled.ok).toBe(false)
    expect(unhandled.error).toContain("HTTP 500")
  })

  it("warns about a request that was created but never run", async () => {
    const h = harness([record("a")])
    await h.run(`use('a').params({ x: 1 })`)
    expect(h.sent).toHaveLength(0)
    expect(h.logs[0]).toContain("没有执行")
  })
})

describe("params()", () => {
  it("fills {{placeholders}}, overrides query and form fields, and merges JSON body keys", () => {
    const get = record("g", { url: "https://api.test/list?page=1", params: "[]" })
    expect(buildSendOptions(get, { params: { page: 3, q: "a b" }, headers: {}, body: {} }, {}).url).toBe("https://api.test/list?page=3&q=a%20b")
    const templated = record("t", { url: "{{base}}/x/{{id}}" })
    const options = buildSendOptions(templated, { params: { id: 42 }, headers: {}, body: {} }, { base: "https://h" })
    expect(options.envVariables).toEqual({ base: "https://h", id: "42" })
    const post = record("p", { method: "POST", bodyType: "raw", rawType: "json", bodyContent: '{"name":"old","n":1}' })
    expect(JSON.parse(buildSendOptions(post, { params: { name: "new", extra: true }, headers: {}, body: {} }, {}).bodyContent!)).toEqual({ name: "new", n: 1, extra: true })
    const form = record("f", { method: "POST", bodyType: "x-www-form-urlencoded", bodyContent: JSON.stringify([{ key: "a", value: "1", enabled: true }]) })
    expect(JSON.parse(buildSendOptions(form, { params: { a: "2", b: "3" }, headers: {}, body: {} }, {}).bodyContent!)).toEqual([{ key: "a", value: "2", enabled: true }, { key: "b", value: "3", enabled: true }])
  })

  it("creates a JSON body for a POST without one and sets headers case-insensitively", () => {
    const post = record("p", { method: "POST", headers: JSON.stringify([{ key: "Authorization", value: "old", enabled: true }]) })
    const options = buildSendOptions(post, { params: { userId: 9 }, headers: { authorization: "Bearer T" }, body: { page: 1 } }, {})
    expect(options.bodyType).toBe("raw")
    expect(JSON.parse(options.bodyContent!)).toEqual({ userId: 9, page: 1 })
    expect(options.headers).toEqual(expect.arrayContaining([{ key: "Authorization", value: "Bearer T", enabled: true }, { key: "Content-Type", value: "application/json", enabled: true }]))
  })

  it("rejects changing a request that already ran", async () => {
    const h = harness([record("a")])
    const result = await h.run(`const c = use('a'); await c; c.params({ x: 1 })`)
    expect(result.ok).toBe(false)
    expect(result.error).toContain("已经发出")
  })
})

describe("queue()", () => {
  it("runs requests in order and resolves with every result", async () => {
    const order: string[] = []
    const h = harness([record("a"), record("b"), record("c")], async (o) => { order.push(o.url); return response({ n: o.url.slice(-1) }) })
    await h.run(`queue([use('a'), use('b'), use('c')]).resolve((all, res) => console.log(all.map(x => x.n).join(','), res.length))`)
    expect(order).toEqual(["https://api.test/a", "https://api.test/b", "https://api.test/c"])
    expect(h.logs).toEqual(["log:a,b,c 3"])
  })

  it("can run in parallel up to a limit", async () => {
    let active = 0
    let peak = 0
    const h = harness(["a", "b", "c", "d"].map((id) => record(id)), async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 15)); active--; return response({}) })
    await h.run(`await queue(['a','b','c','d'].map(id => use(id)), { concurrency: 2 })`)
    expect(peak).toBe(2)
  })

  it("stops at the first failure, unless settle is on and every outcome is returned", async () => {
    const reply = (o: ApiSendOptions) => response({}, o.url.endsWith("/b") ? 404 : 200)
    const strict = harness([record("a"), record("b"), record("c")], reply)
    const failed = await strict.run(`await queue([use('a'), use('b'), use('c')])`)
    expect(failed.ok).toBe(false)
    expect(strict.sent.map((o) => o.url)).toEqual(["https://api.test/a", "https://api.test/b"])
    const lenient = harness([record("a"), record("b"), record("c")], reply)
    await lenient.run(`const r = await queue([use('a'), use('b'), use('c')], { settle: true }); console.log(r.map(x => x.ok).join(','))`)
    expect(lenient.logs).toEqual(["log:true,false,true"])
  })

  it("requires an array", async () => {
    expect((await harness([]).run(`queue(use)`)).error).toContain("需要传入数组")
  })
})

describe("environment and control", () => {
  it("shares env between calls, records updates, and exposes the active variables", async () => {
    const h = harness([record("a", { url: "{{base}}/a" })])
    const result = await h.run(`env.set('token', 'T'); console.log(env.get('base')); await use('a'); env.unset('old')`, { base: "https://h", old: "x" })
    expect(h.sent[0].envVariables).toMatchObject({ base: "https://h", token: "T" })
    expect(result.envUpdates).toEqual({ token: "T", old: null })
  })

  it("stops when cancelled", async () => {
    const controller = new AbortController()
    const h = harness([record("a")])
    const promise = h.run(`await sleep(5000); await use('a')`, {}, controller.signal)
    setTimeout(() => controller.abort(), 20)
    const result = await promise
    expect(result.cancelled).toBe(true)
    expect(result.ok).toBe(false)
    expect(h.sent).toHaveLength(0)
  })

  it("reports syntax errors and runaway synchronous loops", async () => {
    expect((await harness([]).run(`const = 1`)).ok).toBe(false)
    const loop = await harness([]).run(`while (true) {}`)
    expect(loop.ok).toBe(false)
    expect(loop.error).toMatch(/timed out|超时/i)
  }, 15000)

  it("lists the available requests", async () => {
    const h = harness([record("a"), record("b")])
    await h.run(`console.log(use.list().map(x => x.id).join(','))`)
    expect(h.logs).toEqual(["log:a,b"])
    vi.restoreAllMocks()
  })
})
