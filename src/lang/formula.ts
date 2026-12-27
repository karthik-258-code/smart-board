/** Reads school-style formulas such as "2x^2 - sin(x)" and returns a function of x. */
const FUNCTIONS: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
}
type Node = (x: number) => number

export function formula(source: string): { ok: true; fn: Node } | { ok: false; message: string } {
  const text = source.trim().replace(/^(y|f\s*\(\s*x\s*\))\s*=/i, '').replace(/−/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi')
  if (text.length > 300) return { ok: false, message: 'This formula is too long.' }
  const tokens = text.match(/\d+\.?\d*|\.\d+|[a-z]+|\S/gi) ?? []
  let at = 0
  let depth = 0
  const need = (token: string) => { if (tokens[at] !== token) throw new Error(`Expected ${token}${tokens[at] ? ` before ${tokens[at]}` : ' at the end'}.`); at += 1 }

  const sum = (): Node => {
    let left = product()
    while (tokens[at] === '+' || tokens[at] === '-') {
      const plus = tokens[at++] === '+'
      const a = left
      const b = product()
      left = plus ? (x) => a(x) + b(x) : (x) => a(x) - b(x)
    }
    return left
  }
  const product = (): Node => {
    let left = signed()
    while (tokens[at] !== undefined) {
      const token = tokens[at]
      // "2x" and "3(x + 1)" multiply without a sign.
      if (token === '*' || token === '/') at += 1
      else if (!/^[a-z(]/i.test(token)) break
      const a = left
      const b = token === '*' || token === '/' ? signed() : power()
      left = token === '/' ? (x) => a(x) / b(x) : (x) => a(x) * b(x)
    }
    return left
  }
  const signed = (): Node => {
    if (tokens[at] === '-') { at += 1; const value = deeper(signed); return (x) => -value(x) }
    if (tokens[at] === '+') { at += 1; return deeper(signed) }
    return power()
  }
  const power = (): Node => {
    const base = atom()
    if (tokens[at] !== '^') return base
    at += 1
    const exponent = deeper(signed)
    return (x) => base(x) ** exponent(x)
  }
  const deeper = (read: () => Node): Node => {
    depth += 1
    if (depth > 60) throw new Error('This formula is nested too deeply.')
    const value = read()
    depth -= 1
    return value
  }
  const atom = (): Node => {
    const token = tokens[at++]
    if (token === undefined) throw new Error('The formula ends too early.')
    if (/^[\d.]/.test(token) && Number.isFinite(Number(token))) { const value = Number(token); return () => value }
    if (token === '(') { const value = deeper(sum); need(')'); return value }
    if (token === '|') { const value = deeper(sum); need('|'); return (x) => Math.abs(value(x)) }
    const name = token.toLowerCase()
    if (name === 'x') return (x) => x
    if (name === 'pi') return () => Math.PI
    if (name === 'e') return () => Math.E
    if (Object.hasOwn(FUNCTIONS, name)) {
      const fn = FUNCTIONS[name]
      const value = tokens[at] === '(' ? atom() : deeper(power)
      return (x) => fn(value(x))
    }
    throw new Error(`${token} isn't something this graph knows. Use x, numbers and functions such as sin(x).`)
  }
  try {
    const fn = sum()
    if (at < tokens.length) throw new Error(`Unexpected ${tokens[at]}.`)
    return { ok: true, fn }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}
