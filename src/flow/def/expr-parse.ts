import type { Json } from "../types.ts"
import { ExprError, tokenize } from "./expr-tokens.ts"
import type { Token } from "./expr-tokens.ts"
import { ARITY } from "./functions/arity.ts"
import { didYouMean } from "./functions/suggest.ts"

export type Expr =
  | { type: "lit"; value: Json }
  | { type: "list"; items: Expr[] }
  | { type: "name"; name: string }
  | { type: "member"; object: Expr; key: Expr }
  | { type: "call"; fn: string; args: Expr[] }
  | { type: "unary"; op: "!" | "-"; arg: Expr }
  | { type: "binary"; op: string; left: Expr; right: Expr }
  | { type: "ternary"; test: Expr; yes: Expr; no: Expr }

const MAX_DEPTH = 100

/** `sum_of` runs its text once for every row: what makes a list or reads the project would multiply that. */
const NOT_IN_A_ROW = ["sum_of", "range", "matches"]
const MAX_ROW_TEXT = 1000

const LEVELS = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">=", "in"], ["+", "-"], ["*", "/", "%"]]

/** The text `sum_of` takes: an expression over the keys of one row. */
export function parseRow(text: string): Expr {
  if (text.length > MAX_ROW_TEXT) throw new ExprError(`sum_of() takes an expression of at most ${MAX_ROW_TEXT} characters`)
  try {
    return parseExpression(text, true)
  } catch (error) {
    throw new ExprError(`sum_of(): in ${JSON.stringify(text.slice(0, 60))}: ${(error as Error).message}`)
  }
}

export function parseExpression(source: string, row = false): Expr {
  const tokens = tokenize(source)
  const depths = new WeakMap<Expr, number>()
  let pos = 0
  let nesting = 0
  const peek = (): Token => tokens[pos]!
  const next = (): Token => tokens[pos++]!
  const is = (text: string): boolean => (peek().kind === "punct" || (peek().kind === "name" && text === "in")) && peek().text === text
  const eat = (text: string): boolean => {
    if (!is(text)) return false
    pos++
    return true
  }
  const expect = (text: string): void => {
    if (!eat(text)) throw new ExprError(`expected "${text}" but found "${peek().text}" at ${peek().at}`)
  }
  const make = (node: Expr, ...children: Expr[]): Expr => {
    const depth = 1 + Math.max(0, ...children.map((child) => depths.get(child) ?? 1))
    if (depth > MAX_DEPTH) throw new ExprError("expression is nested too deeply")
    depths.set(node, depth)
    return node
  }
  const nested = <T>(fn: () => T): T => {
    if (++nesting > MAX_DEPTH) throw new ExprError("expression is nested too deeply")
    const result = fn()
    nesting--
    return result
  }

  const ternary = (): Expr => nested(() => {
    const test = binary(0)
    if (!eat("?")) return test
    const yes = ternary()
    expect(":")
    const no = ternary()
    return make({ type: "ternary", test, yes, no }, test, yes, no)
  })
  const binary = (level: number): Expr => {
    if (level === LEVELS.length) return unary()
    let left = binary(level + 1)
    for (;;) {
      const op = LEVELS[level]!.find((candidate) => is(candidate))
      if (!op) return left
      pos++
      const right = binary(level + 1)
      left = make({ type: "binary", op, left, right }, left, right)
    }
  }
  const unary = (): Expr => nested(() => {
    const op = is("!") ? "!" : is("-") ? "-" : undefined
    if (!op) return postfix()
    pos++
    const arg = unary()
    return make({ type: "unary", op, arg }, arg)
  })
  const postfix = (): Expr => {
    let node = primary()
    for (;;) {
      if (eat(".")) {
        const token = next()
        // `list.0` is `list[0]`. Two of them, `list.0.1`, arrive as one number.
        if (token.kind === "num" && /^\d+(\.\d+)?$/.test(token.text)) {
          for (const index of token.text.split(".")) node = make({ type: "member", object: node, key: { type: "lit", value: Number(index) } }, node)
          continue
        }
        if (token.kind !== "name") throw new ExprError(`expected a name after "." at ${token.at}`)
        node = make({ type: "member", object: node, key: { type: "lit", value: token.text } }, node)
      } else if (eat("[")) {
        const key = ternary()
        expect("]")
        node = make({ type: "member", object: node, key }, node, key)
      } else return node
    }
  }
  const list = (close: string): Expr[] => {
    const items: Expr[] = []
    if (eat(close)) return items
    do items.push(ternary())
    while (eat(","))
    expect(close)
    return items
  }
  const primary = (): Expr => {
    const token = next()
    if (token.kind === "num" || token.kind === "str") return { type: "lit", value: token.value! }
    if (token.kind === "name") {
      if (token.text === "true" || token.text === "false") return { type: "lit", value: token.text === "true" }
      if (token.text === "null") return { type: "lit", value: null }
      if (token.text === "in") throw new ExprError(`unexpected "in" at ${token.at}`)
      if (!eat("(")) return { type: "name", name: token.text }
      if (!Object.hasOwn(ARITY, token.text)) throw new ExprError(`unknown function "${token.text}"${didYouMean(token.text, Object.keys(ARITY))}`)
      if (row && NOT_IN_A_ROW.includes(token.text)) throw new ExprError(`${token.text}() cannot be used for each row; work it out before`)
      const args = list(")")
      const [min, max] = ARITY[token.text]!
      if (args.length < min || args.length > max) throw new ExprError(`${token.text}() takes ${min === max ? min : `${min} to ${max}`} argument(s), got ${args.length}`)
      // A text written out is checked where it is written, not when it first runs.
      const each = token.text === "sum_of" ? args[1]! : undefined
      if (each?.type === "lit" && typeof each.value === "string") parseRow(each.value)
      return make({ type: "call", fn: token.text, args }, ...args)
    }
    if (token.text === "(") {
      const inner = ternary()
      expect(")")
      return inner
    }
    if (token.text === "[") {
      const items = list("]")
      return make({ type: "list", items }, ...items)
    }
    throw new ExprError(`unexpected "${token.text}" at ${token.at}`)
  }

  const result = ternary()
  if (peek().kind !== "end") throw new ExprError(`unexpected "${peek().text}" at ${peek().at}`)
  return result
}

/** Dotted paths read by an expression, up to the first computed key. */
export function references(expression: string): string[] {
  const found = new Set<string>()
  const path = (node: Expr): { text: string; open: boolean } | undefined => {
    if (node.type === "name") return { text: node.name, open: true }
    if (node.type !== "member") return undefined
    const base = path(node.object)
    if (!base) return walk(node.object), walk(node.key), undefined
    if (base.open && node.key.type === "lit" && (typeof node.key.value === "string" || typeof node.key.value === "number")) {
      return { text: `${base.text}.${node.key.value}`, open: true }
    }
    walk(node.key)
    return { text: base.text, open: false }
  }
  const walk = (node: Expr): undefined => {
    if (node.type === "name" || node.type === "member") {
      const result = path(node)
      if (result) found.add(result.text)
    } else if (node.type === "list") node.items.forEach(walk)
    else if (node.type === "call") node.args.forEach(walk)
    else if (node.type === "unary") walk(node.arg)
    else if (node.type === "binary") walk(node.left), walk(node.right)
    else if (node.type === "ternary") walk(node.test), walk(node.yes), walk(node.no)
  }
  walk(parseExpression(expression))
  return [...found]
}
