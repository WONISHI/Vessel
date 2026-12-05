import { expect, it } from "vitest"
import { describeColor } from "../../src/shared/color-details"

it("returns detailed formats and channels for the same HEX, RGB and RGBA color", () => {
  const details = describeColor("#16A34A")
  expect(details).toEqual({
    input: "#16A34A", hex: "#16A34A", hex8: "#16A34AFF",
    rgb: "rgb(22, 163, 74)", rgba: "rgba(22, 163, 74, 1)",
    hsl: "hsl(142.13, 76.22%, 36.27%)", hsla: "hsla(142.13, 76.22%, 36.27%, 1)",
    hsv: "hsv(142.13, 86.5%, 63.92%)", channels: { r: 22, g: 163, b: 74, a: 1 }, opacity: "100%"
  })
  for (const input of ["16a34a", "RGB(22, 163, 74)", "rgba(22,163,74,1)", "rgb(22 163 74)", 0x16a34a]) {
    expect(describeColor(input)).toEqual({ ...details, input: typeof input === "number" ? "#16a34a" : input })
  }
})

it.each([
  ["#abc", "#AABBCCFF", [170, 187, 204, 1]],
  ["#0f08", "#00FF0088", [0, 255, 0, 136 / 255]],
  ["#12345680", "#12345680", [18, 52, 86, 128 / 255]],
  ["#0000", "#00000000", [0, 0, 0, 0]],
  ["rgba(22, 163, 74, .5)", "#16A34A80", [22, 163, 74, 0.5]],
  ["rgb(100% 0% 50% / 25%)", "#FF008040", [255, 0, 128, 0.25]],
  ["rgba(100%, 0%, 0%, 50%)", "#FF000080", [255, 0, 0, 0.5]],
  [" rgb(1.4 2.6 3e1 / 0) ", "#01031E00", [1, 3, 30, 0]]
] as const)("preserves channels and transparency for %s", (input, hex8, [r, g, b, a]) => {
  const result = describeColor(input)
  expect(result.hex8).toBe(hex8)
  expect(result.channels).toEqual({ r, g, b, a })
  expect(result.rgba.endsWith(`, ${Number(a.toFixed(6))})`)).toBe(true)
  expect(result.opacity).toBe(`${Number((a * 100).toFixed(2))}%`)
})

it.each([
  ["#000", "hsl(0, 0%, 0%)", "hsv(0, 0%, 0%)"],
  ["#fff", "hsl(0, 0%, 100%)", "hsv(0, 0%, 100%)"],
  ["#808080", "hsl(0, 0%, 50.2%)", "hsv(0, 0%, 50.2%)"],
  ["#f00", "hsl(0, 100%, 50%)", "hsv(0, 100%, 100%)"],
  ["#0f0", "hsl(120, 100%, 50%)", "hsv(120, 100%, 100%)"],
  ["#00f", "hsl(240, 100%, 50%)", "hsv(240, 100%, 100%)"]
])("handles achromatic and primary colors without NaN for %s", (input, hsl, hsv) => {
  expect(describeColor(input)).toMatchObject({ hsl, hsv })
})

it.each(["", "#12", "#12345", "#1234567", "#ggg", "red", "rgb(1,2)", "rgba(1,2,3,)", "rgb(1,2,3 / .5)", "rgb(1 2 3 /)", "rgb(1 2 3 / .5 / .5)", "rgb(1px 2 3)", "rgb(NaN, 0, 0)", null, undefined, {}, [], NaN, Infinity, -1, 0x1000000, 1.5])("rejects unsupported input %j with a useful error", input => {
  expect(() => describeColor(input)).toThrow(/\$bg/)
})

it.each(["rgb(256,0,0)", "rgb(-1 0 0)", "rgb(101% 0% 0%)", "rgba(0,0,0,1.1)", "rgba(0 0 0 / -1%)"])("rejects out-of-range channels in %s", input => {
  expect(() => describeColor(input)).toThrow(RangeError)
})
