import { statSync } from "node:fs"
import ts from "typescript"

// 本轮优化背景、失效链与回归入口：docs/performance/编辑器与项目资源库优化上下文.md。
type Entry = { value: unknown; expires: number; dependencies: Map<string, string> }
const entries = new Map<string, Entry>()
const stamp = (path: string) => {
  try { const value = statSync(path); return `${value.mtimeMs}:${value.ctimeMs}:${value.size}` } catch { return "missing" }
}

/** 文件监听使文件列表失效；每次命中还校验依赖时间戳，覆盖项目根目录以外的 extends 配置。 */
export function invalidateProjectConfigurations() { entries.clear() }

/**
 * 2026-12：hover/inlay 等请求曾每次解析配置并扫描文件，实测热请求仅准备阶段就约 28～33ms。
 * 这里只缓存配置/根文件列表，不缓存当前文档内容或诊断结果；新缓冲区必须在调用方重新构建。
 * 构建时须使用传入的 system.readFile，才能记录被继承配置的依赖；直接用 ts.sys.readFile 会漏失效。
 */
export function cachedProjectConfiguration<T>(key: string, build: (system: typeof ts.sys) => T): T {
  const entry = entries.get(key)
  if (entry && entry.expires > Date.now() && [...entry.dependencies].every(([path, version]) => stamp(path) === version)) {
    entries.delete(key); entries.set(key, entry)
    return entry.value as T
  }
  const dependencies = new Map<string, string>()
  const value = build({ ...ts.sys, readFile(path, encoding) {
    dependencies.set(path, stamp(path))
    return ts.sys.readFile(path, encoding)
  } })
  // 三层失效：watch 通知清表、依赖文件 stamp 校验、2 秒到期重建。
  // TTL 补偿无监听目录、新配置/依赖安装等变化；32 项上限避免切换大量目标文件后无限占用内存。
  entries.delete(key); entries.set(key, { value, dependencies, expires: Date.now() + 2000 })
  while (entries.size > 32) entries.delete(entries.keys().next().value!)
  return value
}
