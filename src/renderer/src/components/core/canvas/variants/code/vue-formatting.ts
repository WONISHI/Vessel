import type { Monaco } from "@monaco-editor/react"
import { toast } from "sonner"

let runtime: Promise<typeof import("prettier/standalone")> | undefined
let plugins: Promise<import("prettier").Plugin[]> | undefined

/** Load the browser formatter only when formatting is requested. */
export async function formatVue(source: string, options: { tabSize: number; insertSpaces: boolean }): Promise<string> {
  runtime ??= import("prettier/standalone")
  plugins ??= Promise.all([import("prettier/plugins/html"), import("prettier/plugins/babel"), import("prettier/plugins/typescript"), import("prettier/plugins/estree"), import("prettier/plugins/postcss")])
  const [prettier, loadedPlugins] = await Promise.all([runtime, plugins])
  return prettier.format(source, { parser: "vue", plugins: loadedPlugins, tabWidth: options.tabSize, useTabs: !options.insertSpaces, endOfLine: "auto" })
}

/** Enables Monaco's native Format Document action, context menu and shortcut for Vue. */
export function registerVueFormatting(monaco: Monaco) {
  return monaco.languages.registerDocumentFormattingEditProvider("vue", {
    displayName: "Prettier - Code formatter",
    async provideDocumentFormattingEdits(model, options, token) {
      if (token.isCancellationRequested) return []
      const version = model.getVersionId()
      const source = model.getValue()
      try {
        const text = model.uri?.scheme === "file"
          ? await window.electronAPI.formatVueFile(model.uri.fsPath, source, options)
          : await formatVue(source, options)
        if (token.isCancellationRequested || model.isDisposed() || model.getVersionId() !== version || text === source) return []
        return [{ range: model.getFullModelRange(), text }]
      } catch (error) {
        if (!token.isCancellationRequested && !model.isDisposed() && model.getVersionId() === version) toast.error("Prettier 格式化失败", { description: error instanceof Error ? error.message : String(error) })
        return []
      }
    }
  })
}
