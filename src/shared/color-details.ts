const numericChannel = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%)?$/i
const invalidColor = () => new TypeError('$bg：请输入 HEX、RGB 或 RGBA，例如 "#16A34A"、"rgb(22, 163, 74)"、"rgba(22, 163, 74, 0.5)"')
const round = (value: number, digits = 2) => Number(value.toFixed(digits))

/** Parse a numeric or percentage channel without silently accepting invalid CSS. */
function channel(token: string, maximum: number) {
  const match = token.match(numericChannel)
  if (!match) throw invalidColor()
  const value = Number(match[1])
  const limit = match[2] ? 100 : maximum
  if (!Number.isFinite(value) || value < 0 || value > limit) throw new RangeError(`$bg：颜色通道需在 0–255，透明度需在 0–1，百分比需在 0–100% 范围内`)
  return match[2] ? value / 100 * maximum : value
}

/** Pure console helper. HEX/RGB/HSL omit alpha; HEX8/RGBA/HSLA preserve it. */
export function describeColor(input: unknown) {
  let source: string
  if (typeof input === "number") {
    if (!Number.isInteger(input) || input < 0 || input > 0xffffff) throw invalidColor()
    source = `#${input.toString(16).padStart(6, "0")}`
  } else if (typeof input === "string") source = input.trim()
  else throw invalidColor()

  let r: number, g: number, b: number, a = 1
  const hex = source.match(/^#?([a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})$/i)
  if (hex) {
    const digits = hex[1].length < 5 ? [...hex[1]].map(digit => digit + digit).join("") : hex[1]
    r = parseInt(digits.slice(0, 2), 16)
    g = parseInt(digits.slice(2, 4), 16)
    b = parseInt(digits.slice(4, 6), 16)
    if (digits.length === 8) a = parseInt(digits.slice(6, 8), 16) / 255
  } else {
    const match = source.match(/^rgba?\(([\s\S]*)\)$/i)
    if (!match) throw invalidColor()
    const body = match[1].trim()
    let components: string[], alpha: string | undefined
    if (body.includes(",")) {
      components = body.split(",").map(value => value.trim())
      if (components.length !== 3 && components.length !== 4) throw invalidColor()
      if (components.length === 4) alpha = components.pop()
    } else {
      const parts = body.split("/")
      if (parts.length > 2) throw invalidColor()
      components = parts[0].trim().split(/\s+/)
      if (components.length !== 3) throw invalidColor()
      if (parts.length === 2) alpha = parts[1].trim()
    }
    ;[r, g, b] = components.map(value => Math.round(channel(value, 255)))
    if (alpha !== undefined) a = channel(alpha, 1)
  }

  const red = r / 255, green = g / 255, blue = b / 255
  const max = Math.max(red, green, blue), min = Math.min(red, green, blue)
  const delta = max - min, light = (max + min) / 2
  const hue = delta === 0 ? 0 : (60 * (max === red ? (green - blue) / delta : max === green ? (blue - red) / delta + 2 : (red - green) / delta + 4) + 360) % 360
  const h = round(hue) % 360
  const s = round(delta === 0 ? 0 : delta / (1 - Math.abs(2 * light - 1)) * 100)
  const l = round(light * 100)
  const alpha = round(a, 6)
  const hexValue = `#${[r, g, b].map(value => value.toString(16).padStart(2, "0")).join("")}`.toUpperCase()
  return {
    input: source,
    hex: hexValue,
    hex8: `${hexValue}${Math.round(a * 255).toString(16).padStart(2, "0").toUpperCase()}`,
    rgb: `rgb(${r}, ${g}, ${b})`,
    rgba: `rgba(${r}, ${g}, ${b}, ${alpha})`,
    hsl: `hsl(${h}, ${s}%, ${l}%)`,
    hsla: `hsla(${h}, ${s}%, ${l}%, ${alpha})`,
    hsv: `hsv(${h}, ${round(max === 0 ? 0 : delta / max * 100)}%, ${round(max * 100)}%)`,
    channels: { r, g, b, a },
    opacity: `${round(a * 100)}%`
  }
}
