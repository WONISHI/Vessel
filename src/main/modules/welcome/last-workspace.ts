const LAST_WORKSPACE_KEY = "welcome:lastWorkspace"

/** The welcome page only needs the workspace's identity; its scanned file list is rebuilt when it is opened. */
export function slimLastWorkspace(key: unknown, value: unknown): unknown {
  if (key !== LAST_WORKSPACE_KEY || !value || typeof value !== "object") return value
  const files = (value as { files?: unknown }).files
  return Array.isArray(files) && files.length ? { ...(value as object), files: [] } : value
}
