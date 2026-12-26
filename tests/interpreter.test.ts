import { describe, expect, it } from 'vitest'
import { runCode } from '../src/lang/interpreter.ts'
import { formula } from '../src/lang/formula.ts'
import { SAMPLES } from '../src/lang/samples.ts'

const out = (code: string) => {
  const run = runCode(code)
  if (run.error) throw new Error(`line ${run.error.line}: ${run.error.message}`)
  return run.output.join('\n')
}

describe('running code', () => {
  // Each program is also run by the real engine, so the two must agree.
  const programs: Record<string, string> = {
    arithmetic: 'let a = 7; a += 3 * 2; a %= 5; console.log(a, 2 ** 5, 7 / 2, -a, 5 & 3, 1 << 4, "3" * 2, 1 + "2");',
    loops: 'let s = 0; for (let i = 0; i < 10; i++) { if (i === 3) continue; if (i > 6) break; s += i } let n = 3; do { n-- } while (n > 0); console.log(s, n);',
    labels: 'let c = 0; outer: for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { if (j === 1) continue outer; if (i === 2) break outer; c++ } console.log(c);',
    closures: 'const fs = []; for (let i = 0; i < 3; i++) fs.push(() => i * 2); console.log(fs.map(f => f()).join("-"));',
    counter: 'function make() { let n = 0; return { up() { n++; return this.step + n }, step: 10 } } const c = make(); c.up(); console.log(c.up());',
    recursion: 'function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2) } console.log(fib(10));',
    classes: 'class A { count = 1; #x = 4; constructor(n) { this.n = n } get twice() { return this.n * 2 } hi() { return "A" + this.n + this.#x } static of(n) { return new A(n) } } class B extends A { extra = 5; constructor() { super(7) } hi() { return super.hi() + "B" + this.extra } } const b = new B(); console.log(b.hi(), b.twice, b instanceof A, A.of(2).n, b.count);',
    destructuring: 'let [a, , b = 9, ...r] = [1, 2, undefined, 4, 5]; const { x, y: { z }, ...o } = { x: 1, y: { z: 2 }, p: 3 }; [a, b] = [b, a]; console.log(a, b, r.length, x, z, o.p);',
    methods: 'const l = [5, 1, 4]; l.sort((p, q) => p - q); console.log(l.join(), l.map(v => v * 2).filter(v => v > 4).reduce((p, q) => p + q, 0), l.indexOf(4), l.slice(-2).join(), [[1], [2, 3]].flat().length, l.some(v => v > 4), l.find(v => v > 1));',
    strings: 'const s = "hello"; console.log(s[1], s.length, s.slice(1, 3), s.split("").reverse().join(""), s.toUpperCase(), `${s}!`, s.charCodeAt(0), "a-b".replace("-", "+"));',
    collections: 'const m = new Map([["a", 1]]); m.set("b", 2); const st = new Set([1, 1, 2]); let t = 0; for (const [k, v] of m) t += v; for (const v of st) t += v; console.log(m.get("a"), m.size, st.size, t, m.has("z"), [...m.keys()].join());',
    errors: 'let r = ""; function f() { throw new Error("bad") } try { f() } catch (e) { r += e.message } finally { r += "!" } try { null.x } catch (e) { r += "?" } console.log(r);',
    optional: 'const o = { a: null, f() { return 3 } }; console.log(o.a?.b.c, o.f?.(), o.g?.(), o.a ?? 4); o.a ??= 8; console.log(o.a);',
    switching: 'function k(v) { switch (v) { case 1: return "one"; case 2: case 3: { let q = "few"; return q } default: return "many" } } console.log(k(1), k(3), k(9));',
    objects: 'const o = { a: 1, ["b" + 1]: 2 }; o.c = 3; delete o.a; let ks = ""; for (const k in o) ks += k; console.log(ks, Object.values(o).join(), "c" in o, typeof o, typeof nope, typeof console.log);',
    finallyReturn: 'function f() { for (let i = 0; i < 3; i++) { try { if (i === 1) return i } finally { if (i === 0) continue } } } console.log(f());',
  }
  for (const [name, code] of Object.entries(programs)) {
    it(`matches the real engine: ${name}`, () => {
      const lines: string[] = []
      new Function('console', code)({ log: (...args: unknown[]) => lines.push(args.map(String).join(' ')) })
      expect(out(code)).toBe(lines.join('\n'))
    })
  }

  it('cannot reach the page or the real built-ins', () => {
    const escapes = [
      '[].constructor.constructor("return 1")()', '"".constructor', '(() => 1).constructor', '({}).constructor', '({}).__proto__', '[].__proto__',
      'Math.constructor', 'Array.prototype', 'new Map().constructor', 'console.log.constructor', '(function () { return this })()', 'Object.getPrototypeOf',
    ]
    for (const code of escapes) {
      const run = runCode(`console.log(${code} === undefined)`)
      expect(run.error || run.output[0] === 'true', code).toBeTruthy()
    }
    for (const name of ['window', 'document', 'globalThis', 'fetch', 'localStorage', 'eval', 'Function', 'setTimeout', 'process']) expect(runCode(name).error?.message).toContain('not defined')
    runCode('const o = {}; o["__proto__"] = { polluted: 1 }; o.__proto__.polluted = 2')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('stops programs that never end or grow without limit, quickly', () => {
    const endless = [
      'while (true) {}', 'for (;;) { try { null.x } catch {} }', 'function f() { return f() } f()', 'let s = "ab"; while (true) s += s', 'const a = [1]; while (true) a.push(...a)',
      '"x".repeat(1e9)', 'new Array(1e9)', 'let a = []; a[1e9] = 1', 'const m = new Map(); let i = 0; while (true) m.set(i++, 1)', 'while (true) console.log("hi")', '"x".padStart(1e9)', 'const a = []; a.push(a); console.log(a.flat(Infinity))',
      'let a = Array(9000).fill("aaaaaaaaaa"); while (true) a = [a.join(""), ...a]',
    ]
    for (const code of endless) {
      const start = performance.now()
      const run = runCode(code)
      expect(run.steps.length, code).toBeLessThanOrEqual(3000)
      expect(performance.now() - start, code).toBeLessThan(4000)
      if (!code.includes('flat') && !code.includes('padStart')) expect(run.error, code).not.toBeNull()
    }
  })

  it('gives a line and a plain message for mistakes', () => {
    expect(runCode('let a = 1\nlet b = c').error).toEqual({ message: 'c is not defined.', line: 2 })
    expect(runCode('let n = null\n\nn.left').error).toEqual({ message: "Can't read left of null.", line: 3 })
    expect(runCode('let a = ;').error?.line).toBe(1)
    expect(runCode('const a = 1\na = 2').error?.message).toContain('constant')
    expect(runCode('async function f() {}').error?.message).toContain("isn't supported")
    expect(runCode('[1].nope()').error?.message).toContain('nope')
  })

  it('records lines, variables and touched cells', () => {
    const run = runCode('const list = [3, 1]\nlet i = 1\nlist[i] = 9')
    expect(run.steps.map((step) => step.line)).toEqual([1, 2, 3, null])
    const last = run.steps[3]
    expect(last.touched).toContainEqual({ id: 1, key: '1', write: true })
    expect(last.heap[1]).toMatchObject({ k: 'array', items: [{ v: '3' }, { v: '9' }] })
    expect(run.steps[2].heap[1]).toMatchObject({ items: [{ v: '3' }, { v: '1' }] })
    expect(run.indexNames.list.index).toEqual(['i'])
  })
  it('lists outer variables first and lets an inner one hide them', () => {
    const run = runCode('let a = 1\nlet b = 2\n{ let b = 3\n let c = 4\n console.log(c) }')
    const inside = run.steps.map((step) => step.frames[0].vars.map(([name, value]) => [name, value])).find((vars) => vars.some(([name]) => name === 'c'))!
    expect(inside.map(([name]) => name)).toEqual(['a', 'b', 'c'])
    expect(JSON.stringify(inside[1][1])).toContain('3')
  })
  it('knows low and high belong to the list that mid points into', () => {
    expect(runCode('const a = [1]; let lo = 0, hi = 0; const mid = Math.floor((lo + hi) / 2); a[mid]').indexNames.a.index.sort()).toEqual(['hi', 'lo', 'mid'])
  })
  it('shows each function call as its own frame', () => {
    const run = runCode('function f(n) {\n  if (n === 0) return 0\n  return f(n - 1)\n}\nf(2)')
    expect(Math.max(...run.steps.map((step) => step.frames.length))).toBe(4)
    expect(run.steps.at(-1)!.frames.map((frame) => frame.name)).toEqual(['main'])
  })
})

describe('sample programs', () => {
  for (const sample of SAMPLES) {
    it(`${sample.title} runs to the end`, () => {
      const run = runCode(sample.code)
      expect(run.error).toBeNull()
      expect(run.steps.length).toBeGreaterThan(5)
      expect(run.output.at(-1)).toBe(sample.expect)
    })
  }
})

describe('formulas', () => {
  const at = (source: string, x: number) => {
    const result = formula(source)
    if (!result.ok) throw new Error(result.message)
    return result.fn(x)
  }
  it('reads maths the way it is written', () => {
    expect(at('2x^2 - 3x + 1', 3)).toBe(10)
    expect(at('-x^2', 3)).toBe(-9)
    expect(at('2^3^2', 0)).toBe(512)
    expect(at('y = 3(x+1)(x-1)', 2)).toBe(9)
    expect(at('sin(x)^2 + cos(x)^2', 1.3)).toBeCloseTo(1)
    expect(at('1/2x', 4)).toBe(2)
    expect(at('|x| + 2pi', -1)).toBeCloseTo(1 + 2 * Math.PI)
    expect(at('2^-x', 1)).toBe(0.5)
    expect(at('sqrt x', 9)).toBe(3)
  })
  it('explains what it cannot read', () => {
    for (const bad of ['', '2 +', '(x', 'foo(x)', 'x x )', '1..2', 'constructor(x)', '('.repeat(200)]) expect(formula(bad).ok, bad).toBe(false)
  })
})
