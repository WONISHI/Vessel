import { createRequire } from "node:module"
import { isAbsolute } from "node:path"
import { pathToFileURL } from "node:url"

/** Resolve configuration at the source file, including nested overrides and EditorConfig. */
export async function formatVueFile(path: unknown, source: unknown, options: { tabSize: number; insertSpaces: boolean }): Promise<string> {
  if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0") || !/\.vue$/i.test(path) || typeof source !== "string" ||
    !options || !Number.isInteger(options.tabSize) || options.tabSize < 1 || typeof options.insertSpaces !== "boolean") throw new Error("格式化参数无效")
  const prettier = await import("prettier")
  const config = await prettier.resolveConfig(path, { editorconfig: true, useCache: false })
  const configPath = await prettier.resolveConfigFile(path)
  const require = createRequire(pathToFileURL(configPath ?? path))
  const plugins = config?.plugins?.map(plugin => typeof plugin === "string" && !plugin.startsWith("file:") ? require.resolve(plugin) : plugin)
  return prettier.format(source, {
    parser: "vue", tabWidth: options.tabSize, useTabs: !options.insertSpaces, endOfLine: "auto",
    ...config, plugins, filepath: path
  })
}
