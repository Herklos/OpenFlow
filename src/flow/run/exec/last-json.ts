import type { Json, OutputSchema } from "../../types.ts"

const LIMIT = 1024 * 1024

/** The end of the object or array that opens at `start`, or -1. */
function closing(text: string, start: number): number {
  const stack: string[] = []
  let quoted = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === "\\") i++
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]")
    else if (c === "}" || c === "]") {
      if (stack.pop() !== c) return -1
      if (!stack.length) return i
    }
  }
  return -1
}

function parsed(text: string): { value: Json } | undefined {
  try { return { value: JSON.parse(text) as Json } } catch { return }
}

/** The last JSON value in a reply, fenced or bare. A bare scalar counts only when the schema asks for one. */
export function lastJson(reply: string, schema: OutputSchema): { value: Json } | undefined {
  const text = reply.slice(-LIMIT)
  if (schema.type !== "object" && schema.type !== "array") {
    const fences = [...text.matchAll(/```[a-z]*\s*\n([\s\S]*?)```/g)].map((m) => m[1]!.trim())
    const lines = text.trim().split("\n")
    for (const candidate of [...fences.reverse(), text.trim(), lines.at(-1)!.trim()]) {
      const hit = parsed(candidate)
      if (hit) return hit
    }
  }
  let found: { value: Json } | undefined
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{" && text[i] !== "[") continue
    const end = closing(text, i)
    if (end < 0) continue
    const hit = parsed(text.slice(i, end + 1))
    if (!hit) continue
    found = hit
    i = end
  }
  return found
}
