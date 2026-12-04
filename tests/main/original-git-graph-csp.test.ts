import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect, it } from "vitest"
import { authorizeOriginalGitGraphScripts } from "../../src/shared/original-git-graph-csp"
import { originalGraphBridge } from "../../src/shared/original-git-graph-bridge"
import { originalGraphDocument } from "../../src/renderer/src/components/git-graph/original-document"
import { script } from "virtual:vessel-original-git-graph"
import type { OriginalGraphBootstrap } from "../../src/shared/original-git-graph"

it("authorizes both exact iframe scripts in the inherited app CSP without permitting arbitrary inline code", () => {
  const source = readFileSync(resolve("src/renderer/index.html"), "utf8")
  const html = authorizeOriginalGitGraphScripts(source, script)
  const directive = html.match(/script-src\s+([^;]+);/)![1]
  expect(directive).not.toContain("'unsafe-inline'")
  expect(directive).not.toContain("'unsafe-eval'")
  expect(directive).toContain("'wasm-unsafe-eval'")
  expect(html.match(/frame-src[^;]+;/)?.[0]).toBe(source.match(/frame-src[^;]+;/)?.[0])
  const bootstrap = { initialState: { config: { graph: { colours: ["#0085d9"] } } }, globalState: {}, workspaceState: {}, settings: {} } as unknown as OriginalGraphBootstrap
  const code = (token: string, state: unknown) => [...originalGraphDocument(bootstrap, token, state, false).matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)].map(match => match[1])
  const scripts = code("first-instance", { findWidget: { text: "</script><script>alert(1)</script>" } })
  expect(scripts).toHaveLength(2)
  expect(scripts[0]).toBe(originalGraphBridge)
  expect(code("other-project", null)).toEqual(scripts)
  for (const value of scripts) {
    const hash = createHash("sha256").update(value).digest("base64")
    expect(directive).toContain(`'sha256-${hash}'`)
  }
})
