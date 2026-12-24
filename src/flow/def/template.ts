import type { Json } from "../types.ts"
import { format, isObject, run } from "./expr-eval.ts"
import { parseExpression } from "./expr-parse.ts"
import { ExprError } from "./expr-tokens.ts"

export type Segment = { text: string } | { expr: string; start: number; end: number }

/** Splits a template at `{{ expr }}`. A `}}` inside a quoted string does not close it. */
export function segments(source: string): Segment[] {
  const out: Segment[] = []
  let from = 0
  for (;;) {
    const start = source.indexOf("{{", from)
    if (start < 0) break
    let i = start + 2
    let quote = ""
    while (i < source.length) {
      const c = source[i]!
      if (quote) {
        if (c === "\\") i++
        else if (c === quote) quote = ""
      } else if (c === "'" || c === '"') quote = c
      else if (source.startsWith("}}", i)) break
      i++
    }
    if (i >= source.length) throw new ExprError(`"{{" at ${start} is not closed`)
    if (start > from) out.push({ text: source.slice(from, start) })
    out.push({ expr: source.slice(start + 2, i).trim(), start, end: i + 2 })
    from = i + 2
  }
  if (from < source.length) out.push({ text: source.slice(from) })
  return out
}

export const shellQuote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`

const ALONE_BEFORE = /(^|\n)[ \t]*$/
const ALONE_AFTER = /^[ \t]*(\r?\n|$)/

/** `text`: a line that holds one placeholder which gives empty text is left out. */
function renderString(source: string, scope: Record<string, unknown>, shell: boolean, text: boolean): Json {
  if (!source.includes("{{")) return source
  const parts = segments(source)
  const only = parts.length === 1 ? parts[0]! : undefined
  if (!shell && only && "expr" in only) return run(parseExpression(only.expr), scope)
  const unsafe = shell ? unsafePlaceholders(source, parts) : []
  let out = ""
  let dropped = false
  for (const part of parts) {
    if ("text" in part) {
      out += dropped ? part.text.replace(ALONE_AFTER, "") : part.text
      dropped = false
      continue
    }
    const node = parseExpression(part.expr)
    const value = format(run(node, scope))
    const raw = node.type === "call" && node.fn === "raw"
    if (text && value === "" && ALONE_BEFORE.test(source.slice(0, part.start)) && ALONE_AFTER.test(source.slice(part.end))) {
      out = out.replace(/[ \t]*$/, "")
      // Nothing follows on a last line, so the newline before it goes instead.
      if (!source.slice(part.end).includes("\n")) out = out.replace(/\r?\n$/, "")
      dropped = true
    } else if (!shell || raw) out += value
    else if (unsafe.includes(part.start)) throw new ExprError(`{{ ${part.expr} }} is inside quotes, a comment, a heredoc or after "$" or "\\"; it cannot be quoted safely there`)
    else out += shellQuote(value)
  }
  return out
}

export function renderTemplate(value: Json, scope: Record<string, unknown>, opts: { shell?: boolean; /** A prompt or a record body. */ text?: boolean } = {}): Json {
  const render = (item: Json, depth: number): Json => {
    if (depth > 100) throw new ExprError("template value is nested too deeply")
    if (typeof item === "string") return renderString(item, scope, opts.shell === true, opts.text === true)
    if (Array.isArray(item)) return item.map((child) => render(child, depth + 1))
    if (isObject(item)) return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, render(child, depth + 1)]))
    return item
  }
  return render(value, 0)
}

type Frame = "plain" | "single" | "ansi" | "double" | "paren" | "tick"

/**
 * Offsets of placeholders where single-quoting a value would not keep it inert: inside quotes or a
 * heredoc, or right after `$` or an escaping backslash.
 */
export function unsafePlaceholders(source: string, parts: Segment[]): number[] {
  const holes = new Map<number, number>()
  for (const part of parts) if ("expr" in part && !/^raw\s*\(/.test(part.expr)) holes.set(part.start, part.end)
  const rawEnds = new Map<number, number>()
  for (const part of parts) if ("expr" in part && !holes.has(part.start)) rawEnds.set(part.start, part.end)
  const unsafe: number[] = []
  const stack: Frame[] = ["plain"]
  const heredocs: string[] = []
  let i = 0
  let escaped = -1
  while (i < source.length) {
    const top = stack[stack.length - 1]!
    const end = holes.get(i)
    if (end !== undefined) {
      if (top === "single" || top === "ansi" || top === "double" || escaped === i || source[i - 1] === "$") unsafe.push(i)
      i = end
      continue
    }
    const skip = rawEnds.get(i)
    if (skip !== undefined) { i = skip; continue }
    const c = source[i]!
    if (top === "single") {
      if (c === "'") stack.pop()
    } else if (top === "ansi") {
      // bash and POSIX sh disagree on where `$'a\''` ends, so nothing after it can be trusted.
      if (c === "\\" && source[i + 1] === "'") for (const start of holes.keys()) if (start > i) unsafe.push(start)
      if (c === "\\") i++
      else if (c === "'") stack.pop()
    } else if (c === "\\") {
      escaped = i + 1
      if (!holes.has(i + 1)) i++
    } else if (c === "$" && source[i + 1] === "'" && top !== "double") {
      stack.push("ansi")
      i++
    } else if (c === "$" && source[i + 1] === "(") {
      stack.push("paren")
      i++
    } else if (c === "`") {
      if (top === "tick") stack.pop()
      else stack.push("tick")
    } else if (top === "double") {
      if (c === '"') stack.pop()
    } else if (c === "'") stack.push("single")
    else if (c === '"') stack.push("double")
    else if (c === "(") stack.push("paren")
    else if (c === ")" && top === "paren") stack.pop()
    else if (c === "#" && (i === 0 || /[\s;&|(]/.test(source[i - 1]!))) {
      // A newline inside a quoted value would end the comment.
      while (i + 1 < source.length && source[i + 1] !== "\n") if (holes.has(++i)) unsafe.push(i)
    } else if (c === "<" && source[i + 1] === "<" && source[i + 2] !== "<" && source[i - 1] !== "<") {
      const match = /^<<-?[ \t]*(['"]?)\\?([A-Za-z_][A-Za-z0-9_]*)\1/.exec(source.slice(i))
      if (match) {
        heredocs.push(match[2]!)
        i += match[0].length - 1
      }
    } else if (c === "\n" && heredocs.length) {
      let at = i + 1
      while (heredocs.length && at < source.length) {
        const newline = source.indexOf("\n", at)
        const stop = newline < 0 ? source.length : newline
        if (source.slice(at, stop).replace(/^\t+/, "") === heredocs[0]) heredocs.shift()
        else for (const start of holes.keys()) if (start >= at && start < stop) unsafe.push(start)
        at = stop + 1
      }
      i = at - 1
      continue
    }
    i++
  }
  return unsafe
}
