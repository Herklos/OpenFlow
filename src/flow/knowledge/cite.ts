// `cited(text, passages)`: the addresses a text names that it was not given.
import type { Json } from "../types.ts"

const RUN = /\br-\d{8}-\d{6}-[0-9a-f]+\b/g
const PATH = /(?<![\w/:.-])(?:[\p{L}\p{N}_.-]+\/)*[\p{L}\p{N}_.-]+\.(?:md|markdown|mdx|txt)(?:#[\p{L}\p{M}\p{N}_-]+)?/gu
const ID = /\b[A-Z][A-Z0-9]{0,9}-\d+\b/g

/**
 * A path, a run id, anything in [brackets] written as a record id, and a bare record id whose prefix is that of a
 * passage given: elsewhere `UTF-8` and the like would count.
 */
export function cited(text: string, passages: Json[]): string[] {
  const given = new Set(passages.flatMap((p) => {
    const address = typeof p === "string" ? p : p && typeof p === "object" && !Array.isArray(p) ? p.address : undefined
    return typeof address === "string" ? [address, address.split("#")[0]!] : []
  }))
  const prefixes = new Set([...given].flatMap((a) => /^([A-Z][A-Z0-9]*)-\d+$/.exec(a)?.[1] ?? []))
  const found = new Set<string>()
  for (const match of text.match(RUN) ?? []) found.add(match)
  for (const match of text.match(PATH) ?? []) found.add(match)
  for (const match of text.matchAll(ID)) {
    const bracketed = text[match.index - 1] === "[" && text[match.index + match[0].length] === "]"
    if (bracketed || prefixes.has(match[0].slice(0, match[0].lastIndexOf("-")))) found.add(match[0])
  }
  return [...found].filter((address) => !given.has(address))
}
