/** The upstream size bar accepts arithmetic; parse it without eval or unsafe CSP. */
export function calculate(input: string): number | null {
 const tokens = input.match(/(?:\d*\.\d+|\d+\.?\d*)|[()+*/-]/g) || []
 if (tokens.join('') !== input.replace(/\s/g, '') || !tokens.length || tokens.length > 100) return null
 let index = 0
 const atom = (): number => {
  const token = tokens[index++]
  if (token === '+') return atom()
  if (token === '-') return -atom()
  if (token === '(') { const value = sum(); if (tokens[index++] !== ')') throw new Error('parenthesis'); return value }
  if (token === undefined || !/^\d*\.?\d+$/.test(token)) throw new Error('number')
  return Number(token)
 }
 const product = (): number => { let value = atom(); while (tokens[index] === '*' || tokens[index] === '/') { const op = tokens[index++]; const next = atom(); value = op === '*' ? value * next : value / next } return value }
 const sum = (): number => { let value = product(); while (tokens[index] === '+' || tokens[index] === '-') { const op = tokens[index++]; const next = product(); value = op === '+' ? value + next : value - next } return value }
 try { const value = sum(); return index === tokens.length && Number.isFinite(value) ? value : null } catch { return null }
}
