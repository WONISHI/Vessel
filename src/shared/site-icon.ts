/** Persist only bounded image sources that can be rendered directly. */
export function isSiteIcon(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.length > 65536) return false
  if (/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,.+/is.test(value)) return true
  if (!/^https?:\/\//i.test(value)) return false
  try {
    const url = new URL(value)
    return !!url.hostname && !url.username && !url.password
  } catch { return false }
}
