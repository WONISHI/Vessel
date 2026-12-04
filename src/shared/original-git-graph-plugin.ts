import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import { transformWithEsbuild, type Plugin } from "vite"
import { authorizeOriginalGitGraphScripts } from "./original-git-graph-csp"

/** Compile the original shared-scope scripts identically for the module and its CSP allowlist. */
export async function loadOriginalGitGraphAssets(root: string, watch: (file: string) => void = () => {}) {
  const base = resolve(root, "packages/@vessel/git-graph/upstream")
  const read = (path: string) => { const file = resolve(base, path); watch(file); return readFileSync(file, "utf8") }
  const files = readdirSync(resolve(base, "web")).filter(file => file.endsWith(".ts") && !file.endsWith(".d.ts") && file !== "main.ts" && file !== "utils.ts").sort()
  const types = `namespace GG {\n${read("src/types.ts").replaceAll("export const enum", "export enum")}\n}`
  const targetType = read("web/global.d.ts").match(/const enum TargetType[\s\S]*?\n\t\}/)?.[0]
  if (!targetType) throw new Error("Original Git Graph TargetType enum missing")
  const code = [types, targetType, read("web/utils.ts"), ...files.map(file => read(`web/${file}`)), read("web/main.ts")].join("\n")
  const compiled = await transformWithEsbuild(code, "original-git-graph-web.ts", { loader: "ts", format: "iife", target: "chrome120", minify: true, legalComments: "inline" })
  const styles = readdirSync(resolve(base, "web/styles")).filter(file => file.endsWith(".css") && file !== "main.css").sort()
  const css = [read("web/styles/main.css"), ...styles.map(file => read(`web/styles/${file}`))].join("\n")
  const schema = JSON.parse(read("package.json")).contributes.configuration.properties
  const licenses = [read("LICENSE"), read("licenses/LICENSE_MICROSOFT"), read("licenses/LICENSE_OCTICONS")].join("\n\n")
  return { script: compiled.code, css, schema, licenses }
}

export function originalGitGraphPlugin(root: string): Plugin {
  const id = "virtual:vessel-original-git-graph"
  return {
    name: "vessel-original-git-graph",
    resolveId(source) { return source === id ? `\0${id}` : undefined },
    async load(source) {
      if (source !== `\0${id}`) return
      const { script, css, schema, licenses } = await loadOriginalGitGraphAssets(root, file => this.addWatchFile(file))
      return `export const script=${JSON.stringify(script)};export const css=${JSON.stringify(css)};export const schema=${JSON.stringify(schema)};export const licenses=${JSON.stringify(licenses)};`
    },
    async transformIndexHtml(html) {
      if (!html.includes("script-src")) return html
      const { script } = await loadOriginalGitGraphAssets(root)
      return authorizeOriginalGitGraphScripts(html, script)
    }
  }
}
