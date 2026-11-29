export type DatasetRow = Record<string, string>

/** Parses CSV text (quoted fields, escaped quotes, CRLF, BOM) into rows keyed by the header line. */
export function parseCsv(text: string): DatasetRow[] {
  const records: string[][] = []
  let field = ""
  let record: string[] = []
  let quoted = false
  const source = text.replace(/^\uFEFF/, "")
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i++ } else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ",") { record.push(field); field = "" }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++
      record.push(field); field = ""
      records.push(record); record = []
    } else field += char
  }
  if (field || record.length) { record.push(field); records.push(record) }
  const [header, ...body] = records.filter((item) => item.some((cell) => cell.trim() !== ""))
  if (!header) return []
  const keys = header.map((key) => key.trim())
  return body.map((cells) => Object.fromEntries(keys.map((key, index) => [key, cells[index] ?? ""]).filter(([key]) => key)))
}

/** Parses a JSON array of flat objects into rows, stringifying scalar values. */
export function parseJsonDataset(text: string): DatasetRow[] {
  const data: unknown = JSON.parse(text)
  if (!Array.isArray(data)) throw new Error("JSON 数据文件必须是对象数组")
  return data.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("JSON 数组的每一项必须是对象")
    return Object.fromEntries(Object.entries(item).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]))
  })
}

/** Picks the parser from the file name. */
export function parseDataset(name: string, text: string): DatasetRow[] {
  const rows = /\.json$/i.test(name) ? parseJsonDataset(text) : parseCsv(text)
  if (!rows.length) throw new Error("数据文件中没有可用的数据行")
  return rows
}
