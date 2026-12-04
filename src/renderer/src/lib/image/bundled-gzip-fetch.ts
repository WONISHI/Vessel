/**
 * Production IS-Net chunks are losslessly gzipped at build time; decode only this resource directory in its Worker.
 * Keep resources.json, Blob/image URLs and other requests unchanged. Development uses the original raw files.
 * Restoring fetch in finally prevents this adapter from leaking into another job or unrelated module loading.
 */
export function installBundledGzipFetch(publicPath: string, scope: { fetch: typeof fetch } = globalThis) {
  const original = scope.fetch
  const base = new URL(publicPath).href
  scope.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url)
    const local = url.href.startsWith(base) && /^[a-f0-9]{64}$/.test(url.pathname.slice(url.pathname.lastIndexOf("/") + 1))
    const method = init?.method ?? (input instanceof Request ? input.method : "GET")
    if (!local || method !== "GET") return original.call(scope, input, init)
    url.pathname += ".gz"
    const request = input instanceof Request ? new Request(url, input) : url.href
    const response = await original.call(scope, request, init)
    if (!response.ok || !response.body) throw new Error("本地换底压缩资源缺失，请重新构建应用")
    const headers = new Headers(response.headers)
    headers.delete("content-length"); headers.delete("content-encoding")
    return new Response(response.body.pipeThrough(new DecompressionStream("gzip")), { status: 200, headers })
  }
  return () => { scope.fetch = original }
}
