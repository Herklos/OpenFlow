// `nodes.<id>` inside expressions and templates, and what a step may refer to.
import { segments } from "../../../../../src/flow/def/template.ts"

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")

/** Renames `nodes.from` and `nodes['from']` in an expression, leaving string literals alone. */
export function renameInExpression(expression: string, from: string, to: string): string {
  const id = escape(from)
  const pattern = new RegExp(`('(?:\\\\.|[^'\\\\])*'|"(?:\\\\.|[^"\\\\])*")|(?<![A-Za-z0-9_.\\]-])nodes(\\s*\\.\\s*)${id}(?![A-Za-z0-9_-])|(?<![A-Za-z0-9_.\\]-])nodes(\\s*\\[\\s*)(['"])${id}\\4(\\s*\\])`, "g")
  return expression.replace(pattern, (all, literal, dot, open, quote, close) => (literal ? all : dot !== undefined ? `nodes${dot}${to}` : `nodes${open}${quote}${to}${quote}${close}`))
}

/** The same inside every `{{ }}` of a template. */
export function renameInTemplate(text: string, from: string, to: string): string {
  if (!text.includes("{{")) return text
  let parts: ReturnType<typeof segments>
  try { parts = segments(text) } catch { return text }
  let out = ""
  let at = 0
  for (const part of parts) {
    if (!("expr" in part)) continue
    out += text.slice(at, part.start) + renameInExpression(text.slice(part.start, part.end), from, to)
    at = part.end
  }
  return out + text.slice(at)
}
