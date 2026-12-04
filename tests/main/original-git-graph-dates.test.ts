import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import ts from "typescript"
import { afterEach, expect, it, vi } from "vitest"

// The upstream UI is a collection of global scripts, not importable modules.
// Load its real formatter declarations in isolation so locale, timezone and ISO behavior remain testable.
const file = "packages/@vessel/git-graph/upstream/web/utils.ts"
const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true)
const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node)
  ? ["pad2", "formatShortDate", "formatLongDate"].includes(node.name?.text ?? "")
  : ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(source) === "LONG_DATE_FORMATTER"))
const script = ts.transpile(declarations.map(node => node.getText(source)).join("\n"), { target: ts.ScriptTarget.ES2015 })

function fixture() {
  let formatterCount = 0
  const format = { type: 0, iso: false }
  const api = runInNewContext(script + ";({ formatShortDate, formatLongDate })", {
    Date,
    Intl: { DateTimeFormat: function (...args: Parameters<typeof Intl.DateTimeFormat>) { formatterCount++; return new Intl.DateTimeFormat(...args) } },
    initialState: { config: { dateFormat: format } },
    GG: { DateFormatType: { DateAndTime: 0, DateOnly: 1, Relative: 2 } }
  }) as { formatShortDate(time: number): { title: string; formatted: string }; formatLongDate(time: number): string }
  return { ...api, format, formatterCount: () => formatterCount }
}

afterEach(() => vi.useRealTimers())

it("uses Chinese dates and local time without English weekday/month names", () => {
  const f = fixture(), time = new Date(2026, 11, 3, 16, 21, 30).getTime() / 1000
  expect(f.formatShortDate(time)).toEqual({ title: "2026年12月3日 16:21:30", formatted: "2026年12月3日 16:21" })
  f.format.type = 1
  expect(f.formatShortDate(time).formatted).toBe("2026年12月3日")
  const long = f.formatLongDate(time)
  expect(long).toContain("2026")
  expect(long).toContain("16:21:30")
  expect(long).not.toMatch(/\b(?:Thu|Dec|China Standard Time)\b/)
})

it("retains the explicit ISO format and local numeric timezone offset", () => {
  const f = fixture(), date = new Date(2026, 11, 3, 16, 21, 30), time = date.getTime() / 1000
  f.format.iso = true
  expect(f.formatShortDate(time)).toEqual({ title: "2026-12-03 16:21:30", formatted: "2026-12-03 16:21" })
  expect(f.formatLongDate(time)).toMatch(/^2026-12-03 16:21:30(?:Z| [+-]\d{4})$/)
  expect(new Date(f.formatLongDate(time)).getTime()).toBe(date.getTime())
})

it("localizes relative dates, including future times, without English plural suffixes", () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 3, 16, 0, 0))
  const f = fixture(), now = Date.now() / 1000
  f.format.type = 2
  for (const [seconds, text] of [[0, "0秒前"], [60, "1分钟前"], [7200, "2小时前"], [86400, "1天前"], [604800, "1周前"], [2629800, "1个月前"], [31557600, "1年前"], [-3600, "1小时后"]] as const) {
    expect(f.formatShortDate(now - seconds).formatted).toBe(text)
  }
})

it("reuses the locale formatter across repeated detail and tooltip renders", () => {
  const f = fixture()
  for (let i = 0; i < 100; i++) f.formatLongDate(1700000000 + i)
  expect(f.formatterCount()).toBe(1)
})
