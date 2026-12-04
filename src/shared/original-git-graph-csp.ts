import { createHash } from "node:crypto"
import { originalGraphBridge, originalGraphScriptForHtml } from "./original-git-graph-bridge"

/** srcdoc inherits the app CSP: authorize only these exact scripts, never arbitrary inline code. */
export function authorizeOriginalGitGraphScripts(html: string, script: string) {
  const hashes = [originalGraphBridge, originalGraphScriptForHtml(script)].map(code => `'sha256-${createHash("sha256").update(code).digest("base64")}'`).join(" ")
  return html.replace(/script-src\s+([^;]+);/, (_directive, sources: string) => `script-src ${sources} ${hashes};`)
}

