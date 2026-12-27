import { parse, type AnyNode, type Program } from 'acorn'

/**
 * Runs a useful part of JavaScript one statement at a time and records what every step looked like.
 * Code is walked as a syntax tree and never handed to the browser, so a board from a stranger can be
 * run safely: a program has no way to reach the page, the network or the real built-in objects.
 */
export type SVal = { t: 'num' | 'str' | 'other'; v: string } | { t: 'ref'; id: number }
export type HeapNode =
  | { k: 'array'; items: SVal[]; more: number }
  | { k: 'object'; cls: string; fields: Array<[string, SVal]> }
  | { k: 'map'; entries: Array<[SVal, SVal]> }
  | { k: 'set'; items: SVal[] }
export type Frame = { name: string; vars: Array<[string, SVal]> }
export type Touch = { id: number; key: string; write: boolean }
export type Step = { line: number | null; frames: Frame[]; heap: Record<number, HeapNode>; touched: Touch[]; printed: number }
export type IndexNames = Record<string, { index: string[]; row: string[]; column: string[] }>
export type Run = { steps: Step[]; output: string[]; error: { message: string; line: number } | null; indexNames: IndexNames }

const MAX_STEPS = 3000
const MAX_WORK = 400_000
const MAX_ITEMS = 10_000
const MAX_TEXT = 100_000
const MAX_DEPTH = 250
const MAX_SEEN = 500

type Val = number | string | boolean | null | undefined | Val[] | Obj | Fn | Native | Map<Val, Val> | Set<Val>
class Obj {
  props = new Map<string, Val>()
  cls: Fn | null
  constructor(cls: Fn | null = null) { this.cls = cls }
}
class Fn {
  name: string
  node: AnyNode | null
  scope: Scope
  self: Val
  arrow: boolean
  parent: Fn | null = null
  methods = new Map<string, Fn>()
  getters = new Map<string, Fn>()
  statics = new Map<string, Val>()
  fields: AnyNode[] = []
  isClass = false
  home: Fn | null = null
  constructor(name: string, node: AnyNode | null, scope: Scope, arrow = false, self: Val = undefined) {
    this.name = name; this.node = node; this.scope = scope; this.arrow = arrow; this.self = self
  }
}
class Native {
  name: string
  call: (args: Val[]) => Val
  construct?: (args: Val[]) => Val
  statics = new Map<string, Val>()
  constructor(name: string, call: (args: Val[]) => Val, construct?: (args: Val[]) => Val) { this.name = name; this.call = call; this.construct = construct }
}
const UNSET = Symbol('unset')
type Slot = { value: Val | typeof UNSET; fixed: boolean }
class Scope {
  vars = new Map<string, Slot>()
  parent: Scope | null
  frame: boolean
  constructor(parent: Scope | null, frame = false) { this.parent = parent; this.frame = frame }
  find(name: string): Slot | null {
    return this.vars.get(name) ?? this.parent?.find(name) ?? null
  }
}

/** An error the program itself can catch. */
class Thrown extends Error {
  value: Val
  constructor(value: Val, message: string) { super(message); this.value = value }
}
/** A limit of the runner. The program cannot catch it. */
class Stop extends Error {}

type Signal = { k: 'break' | 'continue'; label: string | null } | { k: 'return'; value: Val } | undefined
type Call = { name: string; scope: Scope; self: Val; fn: Fn | null }
// The syntax tree is checked by "type" while walking it, so loose access keeps the walker readable.
// oxlint-disable-next-line no-explicit-any
type Node = any

const isFn = (v: Val): v is Fn | Native => v instanceof Fn || v instanceof Native
const isObject = (v: Val) => typeof v === 'object' && v !== null
const typeName = (v: Val) => (v === null ? 'null' : Array.isArray(v) ? 'an array' : isFn(v) ? 'a function' : typeof v === 'object' ? 'an object' : v === undefined ? 'undefined' : `a ${typeof v}`)

export function show(value: Val, depth = 0, seen: Set<Val> = new Set()): string {
  if (typeof value === 'string') return depth ? JSON.stringify(value) : value
  if (value instanceof Fn || value instanceof Native) return `${value instanceof Fn && value.isClass ? 'class' : 'function'} ${value.name}`
  if (typeof value !== 'object' || value === null) return Object.is(value, -0) ? '0' : String(value)
  if (seen.has(value) || depth > 4) return '…'
  const next = new Set(seen).add(value)
  const list = (items: Val[]) => items.slice(0, 100).map((item) => show(item, depth + 1, next)).join(', ') + (items.length > 100 ? ', …' : '')
  if (Array.isArray(value)) return `[${list(value)}]`
  if (value instanceof Map) return `Map {${[...value].slice(0, 100).map(([k, v]) => `${show(k, depth + 1, next)} => ${show(v, depth + 1, next)}`).join(', ')}}`
  if (value instanceof Set) return `Set {${list([...value])}}`
  const obj = value as Obj
  if (obj.cls === null && obj.props.has('message') && obj.props.has('name')) return `${show(obj.props.get('name'))}: ${show(obj.props.get('message'))}`
  return `${obj.cls ? `${obj.cls.name} ` : ''}{${[...obj.props].slice(0, 50).map(([k, v]) => `${k}: ${show(v, depth + 1, next)}`).join(', ')}}`
}

/** Finds names used as positions, such as i in list[i], so they can be drawn as pointers. */
export function findIndexNames(tree: Program): IndexNames {
  const found: Record<string, { index: Set<string>; row: Set<string>; column: Set<string> }> = Object.create(null)
  const sources = new Map<string, Set<string>>()
  const names = (node: Node, into: Set<string>) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'Identifier') { into.add(node.name); return }
    if (node.type === 'MemberExpression') return
    if (node.type === 'CallExpression') { node.arguments.forEach((arg: Node) => names(arg, into)); return }
    if (node.type === 'BinaryExpression') { names(node.left, into); names(node.right, into) }
  }
  const entry = (name: string) => (found[name] ??= { index: new Set(), row: new Set(), column: new Set() })
  const visit = (node: Node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(visit); return }
    if (node.type === 'MemberExpression' && node.computed && node.property.type === 'Identifier') {
      if (node.object.type === 'Identifier') { entry(node.object.name).index.add(node.property.name); entry(node.object.name).row.add(node.property.name) }
      else if (node.object.type === 'MemberExpression' && node.object.computed && node.object.object.type === 'Identifier') entry(node.object.object.name).column.add(node.property.name)
    }
    const target = node.type === 'VariableDeclarator' ? node.id : node.type === 'AssignmentExpression' ? node.left : null
    if (target?.type === 'Identifier') {
      const from = sources.get(target.name) ?? new Set<string>()
      names(node.type === 'VariableDeclarator' ? node.init : node.right, from)
      sources.set(target.name, from)
    }
    for (const key in node) if (key !== 'type' && key !== 'loc') visit(node[key])
  }
  visit(tree)
  return Object.fromEntries(Object.entries(found).map(([name, use]) => {
    // In a binary search only mid is an index, but mid is worked out from low and high.
    for (const key of Array.from(use.index)) for (const source of sources.get(key) ?? []) if (source !== name) use.index.add(source)
    return [name, { index: [...use.index], row: [...use.row], column: [...use.column] }]
  }))
}

class Machine {
  steps: Step[] = []
  output: string[] = []
  line = 1
  private work = 0
  private printedText = 0
  private touched: Touch[] = []
  private ids = new WeakMap<object, number>()
  private nextId = 1
  private calls: Call[]
  private globals: Scope

  constructor() {
    const builtins = new Scope(null)
    for (const [name, value] of Object.entries(this.builtins())) builtins.vars.set(name, { value, fixed: true })
    this.globals = new Scope(builtins, true)
    this.calls = [{ name: 'main', scope: this.globals, self: undefined, fn: null }]
  }

  run(tree: Program) {
    this.hoist(tree.body, this.globals)
    for (const node of tree.body) {
      const signal = this.exec(node, this.globals)
      if (signal) break
    }
    this.record(null)
  }

  fail(message: string): never {
    const error = new Obj()
    error.props.set('name', 'Error')
    error.props.set('message', message)
    throw new Thrown(error, message)
  }
  private tick(cost = 1) {
    this.work += cost
    if (this.work > MAX_WORK) throw new Stop('This program runs for too long. Check that every loop ends, or use a smaller input.')
  }

  // Recording

  idOf(value: object): number {
    let id = this.ids.get(value)
    if (!id) { id = this.nextId++; this.ids.set(value, id) }
    return id
  }
  private touch(value: object, key: string, write: boolean) {
    if (this.touched.length < 60) this.touched.push({ id: this.idOf(value), key, write })
  }
  record(line: number | null) {
    if (line !== null) this.line = line
    if (this.steps.length >= MAX_STEPS) throw new Stop(`Stopped after ${MAX_STEPS} steps. Use a smaller input to see it to the end.`)
    const heap: Record<number, HeapNode> = {}
    let seen = 0
    const queue: object[] = []
    const freeze = (value: Val): SVal => {
      if (typeof value === 'number') return { t: 'num', v: Object.is(value, -0) ? '0' : Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(8))) }
      if (typeof value === 'string') return { t: 'str', v: value.length > 40 ? `${value.slice(0, 39)}…` : value }
      if (isFn(value)) return { t: 'other', v: 'function' }
      if (typeof value !== 'object' || value === null) return { t: 'other', v: String(value) }
      const id = this.idOf(value)
      if (!(id in heap)) {
        if (seen > MAX_SEEN) return { t: 'other', v: '…' }
        heap[id] = { k: 'set', items: [] }
        queue.push(value)
      }
      return { t: 'ref', id }
    }
    const frames = this.calls.map((call): Frame => {
      const vars: Array<[string, SVal]> = []
      const names = new Set<string>()
      const scopes: Scope[] = []
      for (let scope: Scope | null = call.scope; scope; scope = scope.parent) {
        scopes.push(scope)
        if (scope.frame) break
      }
      const inScope = scopes.map((scope) => [...scope.vars].filter(([name, slot]) => {
        // An inner variable hides an outer one of the same name.
        if (names.has(name) || slot.value === UNSET || slot.value instanceof Fn || slot.value instanceof Native) return false
        names.add(name)
        return true
      }))
      if (call.self instanceof Obj && call.fn) vars.push(['this', freeze(call.self)])
      for (const list of inScope.reverse()) for (const [name, slot] of list) vars.push([name, freeze(slot.value as Val)])
      return { name: call.name, vars }
    })
    while (queue.length) {
      const value = queue.shift()!
      const id = this.idOf(value)
      if (Array.isArray(value)) {
        const items = value.slice(0, 120).map(freeze)
        seen += items.length
        heap[id] = { k: 'array', items, more: value.length - items.length }
      } else if (value instanceof Map) {
        heap[id] = { k: 'map', entries: [...value].slice(0, 60).map(([k, v]) => [freeze(k as Val), freeze(v as Val)]) }
        seen += value.size
      } else if (value instanceof Set) {
        heap[id] = { k: 'set', items: [...value].slice(0, 60).map((v) => freeze(v as Val)) }
        seen += value.size
      } else if (value instanceof Obj) {
        const fields = [...value.props].filter(([, v]) => !(v instanceof Fn)).slice(0, 40).map(([k, v]): [string, SVal] => [k, freeze(v)])
        heap[id] = { k: 'object', cls: value.cls?.name ?? '', fields }
        seen += fields.length + 1
      }
    }
    this.tick(5 + seen / 4)
    this.steps.push({ line, frames, heap, touched: this.touched, printed: this.output.length })
    this.touched = []
  }

  // Statements

  private hoist(body: Node[], scope: Scope) {
    for (const node of body) {
      if (node.type === 'FunctionDeclaration') scope.vars.set(node.id.name, { value: this.makeFn(node, scope, node.id.name), fixed: false })
      else if (node.type === 'VariableDeclaration' && node.kind !== 'var') for (const d of node.declarations) this.names(d.id).forEach((name) => scope.vars.set(name, { value: UNSET, fixed: false }))
      else if (node.type === 'ClassDeclaration') scope.vars.set(node.id.name, { value: UNSET, fixed: false })
    }
  }
  private names(pattern: Node): string[] {
    switch (pattern?.type) {
      case 'Identifier': return [pattern.name]
      case 'ArrayPattern': return pattern.elements.flatMap((e: Node) => (e ? this.names(e) : []))
      case 'ObjectPattern': return pattern.properties.flatMap((p: Node) => this.names(p.type === 'RestElement' ? p.argument : p.value))
      case 'AssignmentPattern': return this.names(pattern.left)
      case 'RestElement': return this.names(pattern.argument)
      default: return []
    }
  }
  private block(body: Node[], parent: Scope): Signal {
    const scope = new Scope(parent)
    return this.within(scope, () => {
      this.hoist(body, scope)
      for (const node of body) {
        const signal = this.exec(node, scope)
        if (signal) return signal
      }
      return undefined
    })
  }
  private within<T>(scope: Scope, action: () => T): T {
    const call = this.calls.at(-1)!
    const previous = call.scope
    call.scope = scope
    try { return action() } finally { call.scope = previous }
  }

  private exec(node: Node, scope: Scope, label: string | null = null): Signal {
    this.tick()
    const at = node.loc.start.line
    switch (node.type) {
      case 'EmptyStatement': case 'FunctionDeclaration': return undefined
      case 'BlockStatement': return this.block(node.body, scope)
      case 'ExpressionStatement':
        if (node.directive) return undefined
        this.record(at); this.ev(node.expression, scope); return undefined
      case 'VariableDeclaration': this.record(at); this.declare(node, scope); return undefined
      case 'ClassDeclaration': scope.vars.set(node.id.name, { value: this.makeClass(node, scope), fixed: false }); return undefined
      case 'ReturnStatement': this.record(at); return { k: 'return', value: node.argument ? this.ev(node.argument, scope) : undefined }
      case 'IfStatement':
        this.record(at)
        if (this.ev(node.test, scope)) return this.exec(node.consequent, scope)
        return node.alternate ? this.exec(node.alternate, scope) : undefined
      case 'BreakStatement': this.record(at); return { k: 'break', label: node.label?.name ?? null }
      case 'ContinueStatement': this.record(at); return { k: 'continue', label: node.label?.name ?? null }
      case 'LabeledStatement': {
        const signal = this.exec(node.body, scope, node.label.name)
        return signal?.k === 'break' && signal.label === node.label.name ? undefined : signal
      }
      case 'WhileStatement':
        while (true) {
          this.record(at)
          if (!this.ev(node.test, scope)) return undefined
          const out = this.loopBody(node.body, scope, label)
          if (out !== 'next') return out
        }
      case 'DoWhileStatement':
        while (true) {
          const out = this.loopBody(node.body, scope, label)
          if (out !== 'next') return out
          this.record(node.test.loc.start.line)
          if (!this.ev(node.test, scope)) return undefined
        }
      case 'ForStatement': return this.forLoop(node, scope, label, at)
      case 'ForOfStatement': case 'ForInStatement': {
        if (node.await) this.unsupported('for await')
        this.record(at)
        const source = this.ev(node.right, scope)
        const items = node.type === 'ForOfStatement' ? this.iterate(source) : this.keysOf(source)
        for (let index = 0; index < items.length; index += 1) {
          const inner = new Scope(scope)
          const out = this.within(inner, () => {
            if (node.left.type === 'VariableDeclaration') {
              this.hoist([node.left], inner)
              this.bind(node.left.declarations[0].id, items[index], inner, node.left.kind)
            } else this.bind(node.left, items[index], scope, null)
            if (index > 0) this.record(at)
            return this.loopBody(node.body, inner, label)
          })
          if (out !== 'next') return out
        }
        return undefined
      }
      case 'SwitchStatement': {
        this.record(at)
        const value = this.ev(node.discriminant, scope)
        const inner = new Scope(scope)
        return this.within(inner, () => {
          this.hoist(node.cases.flatMap((c: Node) => c.consequent), inner)
          let start = node.cases.findIndex((c: Node) => c.test && this.ev(c.test, inner) === value)
          if (start < 0) start = node.cases.findIndex((c: Node) => !c.test)
          if (start < 0) return undefined
          for (const c of node.cases.slice(start)) for (const child of c.consequent) {
            const signal = this.exec(child, inner)
            if (signal?.k === 'break' && !signal.label) return undefined
            if (signal) return signal
          }
          return undefined
        })
      }
      case 'ThrowStatement': {
        this.record(at)
        const value = this.ev(node.argument, scope)
        throw new Thrown(value, show(value))
      }
      case 'TryStatement': {
        const depth = this.calls.length
        let signal: Signal
        try {
          signal = this.block(node.block.body, scope)
        } catch (error) {
          if (!(error instanceof Thrown) || !node.handler) {
            if (error instanceof Thrown && node.finalizer) { this.calls.length = depth; const last = this.block(node.finalizer.body, scope); if (last) return last }
            throw error
          }
          this.calls.length = depth
          const inner = new Scope(scope)
          if (node.handler.param) this.bind(node.handler.param, error.value, inner, 'let')
          signal = this.block(node.handler.body.body, inner)
        }
        return node.finalizer ? this.block(node.finalizer.body, scope) ?? signal : signal
      }
      default: return this.unsupported(node.type)
    }
  }
  private loopBody(body: Node, scope: Scope, label: string | null): Signal | 'next' {
    const signal = this.exec(body, scope)
    if (!signal) return 'next'
    if (signal.k === 'break' && (!signal.label || signal.label === label)) return undefined
    if (signal.k === 'continue' && (!signal.label || signal.label === label)) return 'next'
    return signal
  }
  private forLoop(node: Node, outer: Scope, label: string | null, at: number): Signal {
    let scope = new Scope(outer)
    const call = this.calls.at(-1)!
    const previous = call.scope
    call.scope = scope
    try {
      this.record(at)
      if (node.init?.type === 'VariableDeclaration') { this.hoist([node.init], scope); this.declare(node.init, scope) } else if (node.init) this.ev(node.init, scope)
      for (let first = true; ; first = false) {
        if (!first) this.record(at)
        this.tick()
        if (node.test && !this.ev(node.test, scope)) return undefined
        const out = this.loopBody(node.body, scope, label)
        if (out !== 'next') return out
        // Each round gets its own copy of the loop variables, as functions made inside expect.
        const copy = new Scope(outer)
        for (const [name, slot] of scope.vars) copy.vars.set(name, { ...slot })
        scope = copy
        call.scope = scope
        if (node.update) this.ev(node.update, scope)
      }
    } finally {
      call.scope = previous
    }
  }
  private declare(node: Node, scope: Scope) {
    for (const d of node.declarations) {
      const value = d.init ? this.ev(d.init, scope, d.id.type === 'Identifier' ? d.id.name : undefined) : undefined
      this.bind(d.id, value, scope, node.kind)
    }
  }
  /** Gives names values. kind is null for a plain assignment such as [a, b] = [b, a]. */
  private bind(pattern: Node, value: Val, scope: Scope, kind: string | null) {
    switch (pattern.type) {
      case 'Identifier': {
        if (kind === null) { this.assignName(pattern.name, value, scope); return }
        let home = scope
        if (kind === 'var') while (!home.frame && home.parent) home = home.parent
        home.vars.set(pattern.name, { value, fixed: kind === 'const' })
        return
      }
      case 'MemberExpression': this.setMember(pattern, value, scope); return
      case 'AssignmentPattern': this.bind(pattern.left, value === undefined ? this.ev(pattern.right, scope) : value, scope, kind); return
      case 'ArrayPattern': {
        const items = this.iterate(value)
        pattern.elements.forEach((element: Node, i: number) => {
          if (element?.type === 'RestElement') this.bind(element.argument, items.slice(i), scope, kind)
          else if (element) this.bind(element, items[i], scope, kind)
        })
        return
      }
      case 'ObjectPattern': {
        const used = new Set<string>()
        for (const property of pattern.properties) {
          if (property.type === 'RestElement') {
            const rest = new Obj()
            if (value instanceof Obj) for (const [k, v] of value.props) if (!used.has(k)) rest.props.set(k, v)
            this.bind(property.argument, rest, scope, kind)
          } else {
            const key = this.keyOf(property, scope)
            used.add(key)
            this.bind(property.value, this.get(value, key), scope, kind)
          }
        }
        return
      }
      default: this.unsupported(pattern.type)
    }
  }
  private assignName(name: string, value: Val, scope: Scope) {
    const slot = scope.find(name)
    if (!slot) this.fail(`${name} is not defined. Declare it first with let ${name} = …`)
    if (slot.value === UNSET) this.fail(`${name} is used before its let or const line.`)
    if (slot.fixed) this.fail(`${name} is a constant and can't be changed.`)
    slot.value = value
  }
  private unsupported(what: string): never {
    throw new Stop(`${what.replace(/(Statement|Expression|Declaration)$/, '')} isn't supported here.`)
  }

  // Expressions

  private ev(node: Node, scope: Scope, name?: string): Val {
    this.tick()
    switch (node.type) {
      case 'Literal':
        if (node.regex || node.bigint) this.unsupported(node.regex ? 'A regular expression' : 'BigInt')
        return node.value as Val
      case 'TemplateLiteral': return this.text(node.quasis.map((q: Node, i: number) => q.value.cooked + (i < node.expressions.length ? show(this.ev(node.expressions[i], scope)) : '')).join(''))
      case 'Identifier': {
        const slot = scope.find(node.name)
        if (!slot) this.fail(`${node.name} is not defined.`)
        if (slot.value === UNSET) this.fail(`${node.name} is used before its let or const line.`)
        return slot.value as Val
      }
      case 'ThisExpression': return this.calls.at(-1)!.self
      case 'ArrayExpression': return this.sized(this.spread(node.elements, scope))
      case 'ObjectExpression': {
        const obj = new Obj()
        for (const property of node.properties) {
          if (property.type === 'SpreadElement') {
            const from = this.ev(property.argument, scope)
            if (from instanceof Obj) for (const [k, v] of from.props) obj.props.set(k, v)
            else if (Array.isArray(from)) from.forEach((v, i) => obj.props.set(String(i), v))
            continue
          }
          if (property.kind !== 'init') this.unsupported('A getter or setter in an object')
          const key = this.keyOf(property, scope)
          const value = this.ev(property.value, scope, key)
          obj.props.set(key, value)
        }
        return obj
      }
      case 'FunctionExpression': case 'ArrowFunctionExpression': return this.makeFn(node, scope, node.id?.name ?? name ?? 'function')
      case 'ClassExpression': return this.makeClass(node, scope, name)
      case 'UnaryExpression': return this.unary(node, scope)
      case 'UpdateExpression': {
        const old = this.number(this.ev(node.argument, scope))
        const next = node.operator === '++' ? old + 1 : old - 1
        this.bind(node.argument, next, scope, null)
        return node.prefix ? next : old
      }
      case 'BinaryExpression':
        if (node.left.type === 'PrivateIdentifier') this.unsupported('A private name')
        return this.binary(node.operator, this.ev(node.left, scope), this.ev(node.right, scope))
      case 'LogicalExpression': {
        const left = this.ev(node.left, scope)
        const stop = node.operator === '&&' ? !left : node.operator === '||' ? !!left : left !== null && left !== undefined
        return stop ? left : this.ev(node.right, scope)
      }
      case 'ConditionalExpression': return this.ev(this.ev(node.test, scope) ? node.consequent : node.alternate, scope)
      case 'SequenceExpression': return node.expressions.reduce((_: Val, child: Node) => this.ev(child, scope), undefined)
      case 'AssignmentExpression': {
        if (node.operator === '=') {
          const value = this.ev(node.right, scope, node.left.type === 'Identifier' ? node.left.name : undefined)
          this.bind(node.left, value, scope, null)
          return value
        }
        const old = this.ev(node.left, scope)
        const operator = node.operator.slice(0, -1)
        if (['&&', '||', '??'].includes(operator)) {
          if (operator === '&&' ? !old : operator === '||' ? !!old : old !== null && old !== undefined) return old
          const value = this.ev(node.right, scope)
          this.bind(node.left, value, scope, null)
          return value
        }
        const value = this.binary(operator, old, this.ev(node.right, scope))
        this.bind(node.left, value, scope, null)
        return value
      }
      case 'ChainExpression': {
        const value = this.chain(node.expression, scope)
        return value === UNSET ? undefined : (value as Val)
      }
      case 'MemberExpression': case 'CallExpression': {
        const value = this.chain(node, scope)
        return value === UNSET ? undefined : (value as Val)
      }
      case 'NewExpression': return this.construct(this.ev(node.callee, scope), this.spread(node.arguments, scope))
      default: return this.unsupported(node.type)
    }
  }
  /** Members and calls; UNSET means an optional chain (?.) ended early. */
  private chain(node: Node, scope: Scope): Val | typeof UNSET {
    if (node.type === 'MemberExpression') {
      if (node.object.type === 'Super') return this.superMethod(node, scope)
      const target = this.link(node.object, scope)
      if (target === UNSET) return UNSET
      if (node.optional && (target === null || target === undefined)) return UNSET
      return this.get(target as Val, this.keyOf(node, scope))
    }
    if (node.type !== 'CallExpression') return this.ev(node, scope)
    if (node.callee.type === 'Super') {
      const call = this.calls.at(-1)!
      const parent = call.fn?.home?.parent
      if (!parent) this.fail('super() only works inside a class that extends another.')
      this.initialise(parent, call.self as Obj, this.spread(node.arguments, scope))
      this.setFields(call.fn!.home!, call.self as Obj)
      return undefined
    }
    let self: Val
    let fn: Val
    if (node.callee.type === 'MemberExpression' && node.callee.object.type !== 'Super') {
      const target = this.link(node.callee.object, scope)
      if (target === UNSET) return UNSET
      if (node.callee.optional && (target === null || target === undefined)) return UNSET
      self = target as Val
      const key = this.keyOf(node.callee, scope)
      fn = this.get(self, key)
      if (!(fn instanceof Fn || fn instanceof Native) && !(node.optional && (fn === null || fn === undefined))) this.fail(`${typeName(self)[0].toUpperCase()}${typeName(self).slice(1)} has no function called ${key}.`)
    } else {
      const callee = this.link(node.callee, scope)
      if (callee === UNSET) return UNSET
      fn = callee as Val
      if (node.callee.type === 'MemberExpression') self = this.calls.at(-1)!.self
    }
    if (node.optional && (fn === null || fn === undefined)) return UNSET
    return this.call(fn, this.spread(node.arguments, scope), self)
  }
  private link(node: Node, scope: Scope) {
    return node.type === 'MemberExpression' || node.type === 'CallExpression' ? this.chain(node, scope) : this.ev(node, scope)
  }
  private spread(nodes: Node[], scope: Scope): Val[] {
    const out: Val[] = []
    for (const node of nodes) {
      if (!node) out.push(undefined)
      else if (node.type === 'SpreadElement') { for (const item of this.iterate(this.ev(node.argument, scope))) out.push(item) } else out.push(this.ev(node, scope))
    }
    return out
  }
  private keyOf(node: Node, scope: Scope): string {
    const key = node.property ?? node.key
    if (key.type === 'PrivateIdentifier') return `#${key.name}`
    if (node.computed) return show(this.ev(key, scope))
    return key.type === 'Literal' ? String(key.value) : key.name
  }
  private unary(node: Node, scope: Scope): Val {
    if (node.operator === 'typeof') {
      if (node.argument.type === 'Identifier' && !scope.find(node.argument.name)) return 'undefined'
      const value = this.ev(node.argument, scope)
      return value instanceof Fn || value instanceof Native ? 'function' : value === null ? 'object' : typeof value
    }
    if (node.operator === 'delete') {
      if (node.argument.type !== 'MemberExpression') this.unsupported('delete on a variable')
      const target = this.ev(node.argument.object, scope)
      if (target instanceof Obj) target.props.delete(this.keyOf(node.argument, scope))
      return true
    }
    const value = this.ev(node.argument, scope)
    switch (node.operator) {
      case '-': return -this.number(value)
      case '+': return this.number(value)
      case '!': return !value
      case '~': return ~this.number(value)
      default: return undefined
    }
  }
  private number(value: Val): number {
    return isObject(value) ? NaN : Number(value)
  }
  private binary(operator: string, a: Val, b: Val): Val {
    switch (operator) {
      case '+':
        if (typeof a === 'string' || typeof b === 'string' || isObject(a) || isObject(b)) return this.text(show(a) + show(b))
        return this.number(a) + this.number(b)
      case '-': return this.number(a) - this.number(b)
      case '*': return this.number(a) * this.number(b)
      case '/': return this.number(a) / this.number(b)
      case '%': return this.number(a) % this.number(b)
      case '**': return this.number(a) ** this.number(b)
      case '&': return this.number(a) & this.number(b)
      case '|': return this.number(a) | this.number(b)
      case '^': return this.number(a) ^ this.number(b)
      case '<<': return this.number(a) << this.number(b)
      case '>>': return this.number(a) >> this.number(b)
      case '>>>': return this.number(a) >>> this.number(b)
      case '===': return a === b
      case '!==': return a !== b
      case '==': return this.loose(a, b)
      case '!=': return !this.loose(a, b)
      case '<': return typeof a === 'string' && typeof b === 'string' ? a < b : this.number(a) < this.number(b)
      case '>': return typeof a === 'string' && typeof b === 'string' ? a > b : this.number(a) > this.number(b)
      case '<=': return typeof a === 'string' && typeof b === 'string' ? a <= b : this.number(a) <= this.number(b)
      case '>=': return typeof a === 'string' && typeof b === 'string' ? a >= b : this.number(a) >= this.number(b)
      case 'in':
        if (b instanceof Obj) return b.props.has(show(a))
        if (Array.isArray(b)) return this.number(a) >= 0 && this.number(a) < b.length
        return this.fail(`"in" needs an object on its right, not ${typeName(b)}.`)
      case 'instanceof':
        if (b instanceof Native) return b.name === 'Array' ? Array.isArray(a) : b.name === 'Map' ? a instanceof Map : b.name === 'Set' ? a instanceof Set : b.name === 'Error' && a instanceof Obj && a.props.has('message')
        for (let cls = a instanceof Obj ? a.cls : null; cls; cls = cls.parent) if (cls === b) return true
        return false
      default: return this.unsupported(operator)
    }
  }
  private loose(a: Val, b: Val): boolean {
    if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null)
    if (isObject(a) || isObject(b) || typeof a === typeof b) return a === b
    return this.number(a) === this.number(b)
  }
  private text(value: string): string {
    if (value.length > MAX_TEXT) throw new Stop('This program builds a text that is too long.')
    this.tick(value.length / 200)
    return value
  }
  private sized<T extends Val[]>(list: T): T {
    if (list.length > MAX_ITEMS) throw new Stop(`Lists can hold up to ${MAX_ITEMS} items here.`)
    this.tick(list.length / 10)
    return list
  }
  private iterate(value: Val): Val[] {
    if (Array.isArray(value)) return value
    if (typeof value === 'string') return [...value]
    if (value instanceof Set) return [...value]
    if (value instanceof Map) return [...value].map(([k, v]) => [k, v])
    return this.fail(`${typeName(value)[0].toUpperCase()}${typeName(value).slice(1)} can't be looped over.`)
  }
  private keysOf(value: Val): string[] {
    if (value instanceof Obj) return [...value.props.keys()]
    if (Array.isArray(value) || typeof value === 'string') return Array.from({ length: value.length }, (_, i) => String(i))
    return []
  }

  // Functions and classes

  private makeFn(node: Node, scope: Scope, name: string): Fn {
    if (node.async) this.unsupported('async')
    if (node.generator) this.unsupported('A generator function')
    const arrow = node.type === 'ArrowFunctionExpression'
    const fn = new Fn(name, node, scope, arrow, arrow ? this.calls.at(-1)?.self : undefined)
    if (arrow) fn.home = this.calls.at(-1)?.fn?.home ?? null
    return fn
  }
  private makeClass(node: Node, scope: Scope, name = 'class'): Fn {
    const cls = new Fn(node.id?.name ?? name, null, scope)
    cls.isClass = true
    if (node.superClass) {
      const parent = this.ev(node.superClass, scope)
      if (!(parent instanceof Fn) || !parent.isClass) this.fail('A class can only extend another class from this program.')
      cls.parent = parent
    }
    for (const member of node.body.body as Node[]) {
      if (member.type === 'StaticBlock' || member.kind === 'set') this.unsupported(member.type === 'StaticBlock' ? 'A static block' : 'A setter')
      const key = this.keyOf(member, scope)
      if (member.type === 'PropertyDefinition') {
        if (member.static) cls.statics.set(key, member.value ? this.ev(member.value, scope) : undefined)
        else cls.fields.push(member)
        continue
      }
      const fn = this.makeFn(member.value, scope, key)
      fn.home = cls
      if (member.kind === 'constructor') cls.node = fn.node
      else if (member.static) cls.statics.set(key, fn)
      else if (member.kind === 'get') cls.getters.set(key, fn)
      else cls.methods.set(key, fn)
    }
    return cls
  }
  private superMethod(node: Node, scope: Scope): Val {
    const key = this.keyOf(node, scope)
    for (let cls = this.calls.at(-1)!.fn?.home?.parent ?? null; cls; cls = cls.parent) {
      const method = cls.methods.get(key)
      if (method) return method
    }
    return undefined
  }
  private setFields(cls: Fn, self: Obj) {
    const scope = new Scope(cls.scope, true)
    this.calls.push({ name: cls.name, scope, self, fn: cls })
    for (const field of cls.fields as Node[]) self.props.set(this.keyOf(field, scope), field.value ? this.ev(field.value, scope) : undefined)
    this.calls.pop()
  }
  private initialise(cls: Fn, self: Obj, args: Val[]) {
    if (!cls.parent) this.setFields(cls, self)
    if (cls.node) {
      const fn = new Fn(cls.name, cls.node, cls.scope)
      fn.home = cls
      this.invoke(fn, args, self, `new ${cls.name}`)
    } else if (cls.parent) {
      this.initialise(cls.parent, self, args)
      this.setFields(cls, self)
    }
  }
  private construct(callee: Val, args: Val[]): Val {
    if (callee instanceof Native) {
      if (!callee.construct) this.fail(`${callee.name} can't be used with new.`)
      return callee.construct(args)
    }
    if (!(callee instanceof Fn) || callee.arrow) this.fail(`new needs a class, not ${typeName(callee)}.`)
    const self = new Obj(callee)
    if (callee.isClass) this.initialise(callee, self, args)
    else {
      const result = this.invoke(callee, args, self, `new ${callee.name}`)
      if (isObject(result)) return result
    }
    return self
  }
  call(fn: Val, args: Val[], self: Val = undefined): Val {
    if (fn instanceof Native) return fn.call(args)
    if (!(fn instanceof Fn)) this.fail(`${typeName(fn)[0].toUpperCase()}${typeName(fn).slice(1)} can't be called like a function.`)
    if (fn.isClass) this.fail(`Use new ${fn.name}(…) to make one.`)
    return this.invoke(fn, args, fn.arrow ? fn.self : self, fn.name)
  }
  private invoke(fn: Fn, args: Val[], self: Val, label: string): Val {
    if (this.calls.length >= MAX_DEPTH) throw new Stop(`Too many calls inside each other (${MAX_DEPTH}). Check that the recursion reaches its stopping case.`)
    const node = fn.node as Node
    const scope = new Scope(fn.scope, true)
    const shown = args.slice(0, node.params.length).map((arg) => (isObject(arg) ? '…' : show(arg, 1).slice(0, 12))).join(', ')
    this.calls.push({ name: `${label}(${shown})`, scope, self, fn })
    const line = this.line
    node.params.forEach((param: Node, i: number) => {
      if (param.type === 'RestElement') this.bind(param.argument, args.slice(i), scope, 'let')
      else this.bind(param, args[i], scope, 'let')
    })
    let result: Val
    if (node.body.type !== 'BlockStatement') result = this.ev(node.body, scope)
    else {
      this.hoist(node.body.body, scope)
      for (const child of node.body.body) {
        const signal = this.exec(child, scope)
        if (signal?.k === 'return') { result = signal.value; break }
      }
    }
    this.calls.pop()
    this.line = line
    return result
  }

  // Members

  private setMember(node: Node, value: Val, scope: Scope) {
    const target = this.ev(node.object, scope)
    const key = this.keyOf(node, scope)
    if (Array.isArray(target)) {
      if (key === 'length') { const n = this.number(value); if (!(n >= 0 && n <= MAX_ITEMS)) this.fail('That is not a valid list length.'); target.length = Math.min(n, target.length); return }
      const index = Number(key)
      if (!Number.isInteger(index) || index < 0) this.fail(`${key} is not a position in this list. Positions start at 0.`)
      if (index >= MAX_ITEMS) throw new Stop(`Lists can hold up to ${MAX_ITEMS} items here.`)
      while (target.length < index) target.push(undefined)
      target[index] = value
      this.touch(target, String(index), true)
    } else if (target instanceof Obj) {
      if (target.props.size > MAX_ITEMS) throw new Stop('This object has too many entries.')
      target.props.set(key, value)
      this.touch(target, key, true)
    } else if (target instanceof Fn) target.statics.set(key, value)
    else this.fail(`Can't set ${key} on ${typeName(target)}.`)
  }
  get(target: Val, key: string): Val {
    if (target === null || target === undefined) this.fail(`Can't read ${key} of ${target}.`)
    if (Array.isArray(target)) {
      if (key === 'length') return target.length
      if (/^\d+$/.test(key)) { this.touch(target, key, false); return target[Number(key)] }
      return this.arrayMethod(target, key)
    }
    if (typeof target === 'string') {
      if (key === 'length') return target.length
      if (/^\d+$/.test(key)) return target[Number(key)]
      return this.stringMethod(target, key)
    }
    if (typeof target === 'number') {
      if (key === 'toString') return new Native(key, ([base]) => target.toString(base === undefined ? 10 : clampBase(this.number(base))))
      if (key === 'toFixed') return new Native(key, ([digits]) => target.toFixed(Math.min(20, Math.max(0, this.number(digits ?? 0) || 0))))
      return undefined
    }
    if (target instanceof Map || target instanceof Set) return this.collectionMethod(target, key)
    if (target instanceof Fn || target instanceof Native) {
      for (let cls: Fn | Native | null = target; cls; cls = cls instanceof Fn ? cls.parent : null) if (cls.statics.has(key)) return cls.statics.get(key)
      return key === 'name' ? target.name : undefined
    }
    if (target instanceof Obj) {
      if (target.props.has(key)) { this.touch(target, key, false); return target.props.get(key) }
      for (let cls = target.cls; cls; cls = cls.parent) {
        const getter = cls.getters.get(key)
        if (getter) return this.invoke(getter, [], target, key)
        const method = cls.methods.get(key)
        if (method) return method
      }
      if (key === 'hasOwnProperty') return new Native(key, ([name]) => target.props.has(show(name)))
      if (key === 'toString') return new Native(key, () => show(target))
    }
    return undefined
  }
  private arrayMethod(list: Val[], key: string): Val {
    const native = (call: (args: Val[]) => Val) => new Native(key, call)
    const from = (value: Val, fallback: number) => (value === undefined ? fallback : this.number(value))
    const each = (fn: Val, visit: (result: Val, item: Val, index: number) => boolean | void) => {
      for (let i = 0; i < list.length; i += 1) if (visit(this.call(fn, [list[i], i, list]), list[i], i)) return
    }
    const wrote = (index: number) => this.touch(list, String(index), true)
    this.tick(list.length / 50)
    switch (key) {
      case 'push': return native((args) => { for (const arg of args) { list.push(arg); wrote(list.length - 1) } this.sized(list); return list.length })
      case 'pop': return native(() => list.pop())
      case 'shift': return native(() => list.shift())
      case 'unshift': return native((args) => { list.unshift(...args); args.forEach((_, i) => wrote(i)); this.sized(list); return list.length })
      case 'slice': return native(([a, b]) => list.slice(from(a, 0), from(b, list.length)))
      case 'splice': return native((args) => {
        const out = args.length < 2 ? list.splice(from(args[0], 0)) : list.splice(from(args[0], 0), from(args[1], 0), ...args.slice(2))
        this.sized(list)
        return out
      })
      case 'concat': return native((args) => this.sized(list.concat(...args.map((arg) => (Array.isArray(arg) ? arg : [arg])))))
      case 'join': return native(([by]) => this.text(list.map((item) => (item === null || item === undefined ? '' : show(item))).join(by === undefined ? ',' : show(by))))
      case 'reverse': return native(() => { list.reverse(); list.forEach((_, i) => wrote(i)); return list })
      case 'indexOf': return native(([item]) => list.indexOf(item))
      case 'lastIndexOf': return native(([item]) => list.lastIndexOf(item))
      case 'includes': return native(([item]) => list.includes(item))
      case 'at': return native(([index]) => list.at(this.number(index)))
      case 'fill': return native(([value, a, b]) => list.fill(value, from(a, 0), from(b, list.length)))
      case 'flat': return native(([depth]) => this.sized((list as unknown[]).flat(Math.min(10, from(depth, 1))) as Val[]))
      case 'keys': return native(() => list.map((_, i) => i))
      case 'values': return native(() => [...list])
      case 'entries': return native(() => list.map((item, i) => [i, item]))
      case 'sort': return native(([compare]) => {
        if (compare === undefined) list.sort((a, b) => (show(a) < show(b) ? -1 : show(a) > show(b) ? 1 : 0))
        else list.sort((a, b) => this.number(this.call(compare, [a, b])))
        list.forEach((_, i) => wrote(i))
        return list
      })
      case 'forEach': return native(([fn]) => { each(fn, () => undefined); return undefined })
      case 'map': return native(([fn]) => { const out: Val[] = []; each(fn, (result) => { out.push(result) }); return out })
      case 'flatMap': return native(([fn]) => { const out: Val[] = []; each(fn, (result) => { if (Array.isArray(result)) out.push(...result); else out.push(result) }); return this.sized(out) })
      case 'filter': return native(([fn]) => { const out: Val[] = []; each(fn, (result, item) => { if (result) out.push(item) }); return out })
      case 'find': return native(([fn]) => { let out: Val; each(fn, (result, item) => { if (result) { out = item; return true } }); return out })
      case 'findIndex': return native(([fn]) => { let out = -1; each(fn, (result, _, i) => { if (result) { out = i; return true } }); return out })
      case 'some': return native(([fn]) => { let out = false; each(fn, (result) => { if (result) { out = true; return true } }); return out })
      case 'every': return native(([fn]) => { let out = true; each(fn, (result) => { if (!result) { out = false; return true } }); return out })
      case 'reduce': case 'reduceRight': return native((args) => {
        const items = key === 'reduce' ? [...list.keys()] : [...list.keys()].reverse()
        if (args.length < 2 && items.length === 0) this.fail('reduce needs a starting value for an empty list.')
        let total = args.length > 1 ? args[1] : list[items.shift()!]
        for (const i of items) total = this.call(args[0], [total, list[i], i, list])
        return total
      })
      default: return undefined
    }
  }
  private stringMethod(text: string, key: string): Val {
    const native = (call: (args: Val[]) => Val) => new Native(key, call)
    const n = (value: Val, fallback: number) => (value === undefined ? fallback : this.number(value))
    this.tick(text.length / 200)
    switch (key) {
      case 'charAt': return native(([i]) => text.charAt(n(i, 0)))
      case 'charCodeAt': case 'codePointAt': return native(([i]) => text.charCodeAt(n(i, 0)))
      case 'at': return native(([i]) => text.at(n(i, 0)))
      case 'slice': return native(([a, b]) => text.slice(n(a, 0), n(b, text.length)))
      case 'substring': return native(([a, b]) => text.substring(n(a, 0), n(b, text.length)))
      case 'indexOf': return native(([part]) => text.indexOf(show(part)))
      case 'lastIndexOf': return native(([part]) => text.lastIndexOf(show(part)))
      case 'includes': return native(([part]) => text.includes(show(part)))
      case 'startsWith': return native(([part]) => text.startsWith(show(part)))
      case 'endsWith': return native(([part]) => text.endsWith(show(part)))
      case 'toUpperCase': return native(() => text.toUpperCase())
      case 'toLowerCase': return native(() => text.toLowerCase())
      case 'trim': return native(() => text.trim())
      case 'split': return native(([by]) => this.sized(by === undefined ? [text] : text.split(show(by))))
      case 'repeat': return native(([count]) => { const times = n(count, 0); if (!(times >= 0)) this.fail('repeat needs a number of 0 or more.'); if (text.length * times > MAX_TEXT) throw new Stop('This program builds a text that is too long.'); return text.repeat(times) })
      case 'padStart': return native(([size, by]) => text.padStart(Math.min(MAX_TEXT, n(size, 0)), by === undefined ? ' ' : show(by)))
      case 'padEnd': return native(([size, by]) => text.padEnd(Math.min(MAX_TEXT, n(size, 0)), by === undefined ? ' ' : show(by)))
      case 'replace': return native(([a, b]) => this.text(text.replace(show(a), () => show(b))))
      case 'replaceAll': return native(([a, b]) => { const part = show(a); if (!part) this.fail('replaceAll needs a text to look for.'); return this.text(text.split(part).join(show(b).slice(0, 1000))) })
      case 'concat': return native((args) => this.text(text + args.map((arg) => show(arg)).join('')))
      case 'localeCompare': return native(([other]) => text.localeCompare(show(other)))
      case 'toString': return native(() => text)
      default: return undefined
    }
  }
  private collectionMethod(target: Map<Val, Val> | Set<Val>, key: string): Val {
    const native = (call: (args: Val[]) => Val) => new Native(key, call)
    const guard = () => { if (target.size > MAX_ITEMS) throw new Stop(`Maps and sets can hold up to ${MAX_ITEMS} entries here.`) }
    const label = (value: Val) => show(value)
    switch (key) {
      case 'size': return target.size
      case 'has': return native(([item]) => { this.touch(target, label(item), false); return target.has(item) })
      case 'delete': return native(([item]) => target.delete(item))
      case 'clear': return native(() => { target.clear(); return undefined })
      case 'forEach': return native(([fn]) => { for (const [k, v] of Array.from<[Val, Val]>(target.entries())) this.call(fn, [v, k, target]); return undefined })
      case 'values': return native(() => [...target.values()])
      case 'keys': return native(() => [...target.keys()])
      case 'entries': return native(() => [...target.entries()].map(([k, v]) => [k, v]))
      case 'get': if (target instanceof Map) return native(([item]) => { this.touch(target, label(item), false); return target.get(item) }); return undefined
      case 'set': if (target instanceof Map) return native(([k, v]) => { target.set(k, v); guard(); this.touch(target, label(k), true); return target }); return undefined
      case 'add': if (target instanceof Set) return native(([item]) => { target.add(item); guard(); this.touch(target, label(item), true); return target }); return undefined
      default: return undefined
    }
  }

  // Built-in names

  private builtins(): Record<string, Val> {
    const space = (entries: Record<string, Val | ((...args: Val[]) => Val)>) => {
      const obj = new Obj()
      for (const [name, value] of Object.entries(entries)) obj.props.set(name, typeof value === 'function' ? new Native(name, (args) => value(...args)) : value)
      return obj
    }
    const num = (value: Val) => this.number(value)
    const print = (...args: Val[]) => {
      const text = args.map((arg) => show(arg)).join(' ').slice(0, 2000)
      this.printedText += text.length
      if (this.output.length >= 1000 || this.printedText > MAX_TEXT) throw new Stop('This program prints too much.')
      this.output.push(text)
      return undefined
    }
    const math: Record<string, Val | ((...args: Val[]) => Val)> = { PI: Math.PI, E: Math.E, LN2: Math.LN2, LN10: Math.LN10, SQRT2: Math.SQRT2 }
    for (const name of ['abs', 'ceil', 'floor', 'round', 'trunc', 'sign', 'sqrt', 'cbrt', 'exp', 'log', 'log2', 'log10', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan'] as const) math[name] = (x) => Math[name](num(x))
    for (const name of ['min', 'max', 'hypot'] as const) math[name] = (...args) => Math[name](...args.map(num))
    math.pow = (a, b) => num(a) ** num(b)
    math.atan2 = (a, b) => Math.atan2(num(a), num(b))
    math.random = () => Math.random()

    const list = (args: Val[]): Val[] => {
      if (args.length === 1 && typeof args[0] === 'number') {
        if (!Number.isInteger(args[0]) || args[0] < 0) this.fail('That is not a valid list length.')
        if (args[0] > MAX_ITEMS) throw new Stop(`Lists can hold up to ${MAX_ITEMS} items here.`)
        return Array.from({ length: args[0] }, () => undefined)
      }
      return args
    }
    const array = new Native('Array', list, list)
    array.statics.set('isArray', new Native('isArray', ([value]) => Array.isArray(value)))
    array.statics.set('of', new Native('of', (args) => args))
    array.statics.set('from', new Native('from', ([source, fn]) => {
      const items = source instanceof Obj && source.props.has('length') ? list([source.props.get('length')]) : [...this.iterate(source)]
      return fn === undefined ? items : items.map((item, i) => this.call(fn, [item, i]))
    }))
    const error = (args: Val[]) => { const obj = new Obj(); obj.props.set('name', 'Error'); obj.props.set('message', args[0] === undefined ? '' : show(args[0])); return obj }
    const needNew = (name: string) => () => this.fail(`Use new ${name}() to make one.`)
    const number = new Native('Number', ([value]) => (value === undefined ? 0 : num(value)))
    for (const name of ['MAX_SAFE_INTEGER', 'MIN_SAFE_INTEGER', 'MAX_VALUE', 'EPSILON', 'POSITIVE_INFINITY', 'NEGATIVE_INFINITY'] as const) number.statics.set(name, Number[name])
    for (const name of ['isInteger', 'isFinite', 'isNaN', 'isSafeInteger'] as const) number.statics.set(name, new Native(name, ([value]) => Number[name](value)))
    const parseIntNative = new Native('parseInt', ([value, base]) => Number.parseInt(show(value), base === undefined ? undefined : num(base)))
    const parseFloatNative = new Native('parseFloat', ([value]) => Number.parseFloat(show(value)))
    number.statics.set('parseInt', parseIntNative)
    number.statics.set('parseFloat', parseFloatNative)
    const string = new Native('String', ([value]) => (value === undefined ? '' : show(value)))
    string.statics.set('fromCharCode', new Native('fromCharCode', (args) => String.fromCharCode(...args.map(num))))
    const entries = (value: Val): Array<[string, Val]> => (value instanceof Obj ? [...value.props] : Array.isArray(value) ? value.map((v, i) => [String(i), v]) : [])

    return {
      undefined, NaN, Infinity,
      Math: space(math),
      console: space({ log: print, info: print, warn: print, error: print }),
      Object: space({
        keys: (value) => entries(value).map(([k]) => k),
        values: (value) => entries(value).map(([, v]) => v),
        entries: (value) => entries(value).map(([k, v]) => [k, v]),
        assign: (target, ...sources) => { if (!(target instanceof Obj)) this.fail('Object.assign needs an object.'); for (const source of sources) for (const [k, v] of entries(source)) target.props.set(k, v); return target },
        fromEntries: (pairs) => { const obj = new Obj(); for (const pair of this.iterate(pairs)) { const [k, v] = this.iterate(pair); obj.props.set(show(k), v) } return obj },
        freeze: (value) => value,
      }),
      JSON: space({ stringify: (value) => this.text(show(value, 1)) }),
      Array: array, Number: number, String: string,
      Boolean: new Native('Boolean', ([value]) => !!value),
      Map: new Native('Map', needNew('Map'), ([source]) => { const map = new Map<Val, Val>(); if (source !== undefined && source !== null) for (const pair of this.iterate(source)) { const [k, v] = this.iterate(pair); map.set(k, v) } return map }),
      Set: new Native('Set', needNew('Set'), ([source]) => new Set(source === undefined || source === null ? [] : this.iterate(source))),
      Error: new Native('Error', error, error),
      parseInt: parseIntNative, parseFloat: parseFloatNative,
      isNaN: new Native('isNaN', ([value]) => Number.isNaN(num(value))),
      isFinite: new Native('isFinite', ([value]) => Number.isFinite(num(value))),
    }
  }
}
const clampBase = (base: number) => (base >= 2 && base <= 36 ? Math.trunc(base) : 10)

export function runCode(code: string): Run {
  let tree: Program
  try {
    tree = parse(code, { ecmaVersion: 2022, locations: true })
  } catch (error) {
    const { message, loc } = error as Error & { loc?: { line: number } }
    return { steps: [], output: [], indexNames: {}, error: { message: message.replace(/ \(\d+:\d+\)$/, ''), line: loc?.line ?? 1 } }
  }
  const machine = new Machine()
  let error: Run['error'] = null
  try {
    machine.run(tree)
  } catch (problem) {
    const message = problem instanceof Thrown || problem instanceof Stop ? problem.message
      : problem instanceof RangeError ? 'This program goes too deep. Check that its recursion ends.' : 'This program could not be run.'
    error = { message: message.replace(/^Error: /, ''), line: machine.line }
  }
  return { steps: machine.steps, output: machine.output, indexNames: findIndexNames(tree), error }
}
