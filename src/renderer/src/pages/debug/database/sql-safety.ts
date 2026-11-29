/** Removes comments and quoted text so keywords inside them are ignored. */
function strip(sql: string) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/`[^`]*`/g, "``")
}

/** Returns a warning when the SQL can destroy data without an obvious restriction; otherwise undefined. */
export function destructiveReason(sql: string): string | undefined {
  for (const statement of strip(sql).split(";")) {
    const text = statement.trim()
    if (!text) continue
    if (/^(drop|truncate)\b/i.test(text)) return `包含 ${text.split(/\s+/)[0].toUpperCase()} 语句，会永久删除数据或结构。`
    if (/^alter\s+table\b[\s\S]*\bdrop\b/i.test(text)) return "包含删除列或约束的 ALTER TABLE 语句。"
    if (/^(delete|update)\b/i.test(text) && !/\bwhere\b/i.test(text)) return `${text.split(/\s+/)[0].toUpperCase()} 语句没有 WHERE 条件，会影响整张表的所有行。`
  }
  return undefined
}
