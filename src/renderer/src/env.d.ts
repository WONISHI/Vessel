/// <reference types="vite/client" />
/// <reference types="vite-plugin-svgr/client" />

declare module "monaco-editor/esm/vs/base/common/glob.js" {
  export function parse(pattern: string): (path: string) => boolean
}

declare module "*?guest-script" {
  const script: string
  export default script
}

declare module "virtual:vessel-original-git-graph" {
  export const script: string
  export const css: string
  export const licenses: string
  export const schema: Record<string, { type: string | string[]; default?: unknown; enum?: unknown[]; description?: string; markdownDescription?: string; deprecationMessage?: string }>
}
