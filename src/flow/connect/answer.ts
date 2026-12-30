// What an outside service answered, as text and values: nothing it said may change on the way without a word.
import type { Json } from "../types.ts"

/** Text the header names no character set for: UTF-8, and where it is not, what browsers take it for. */
const FALLBACK = "windows-1252"
const TEXTUAL = /^(text\/|application\/(.+\+)?(json|xml|yaml|javascript|x-www-form-urlencoded|x-ndjson|csv)\b)/i

function decoder(charset: string, fatal: boolean): TextDecoder | undefined {
  try { return new TextDecoder(charset, { fatal }) } catch { return }
}

/** The bytes as text in the character set the server names, or undefined when they are no text. */
export function answerText(bytes: Buffer, contentType: string | null): string | undefined {
  const type = contentType ?? ""
  const named = /;\s*charset="?([^";\s]+)/i.exec(type)?.[1]
  const known = named ? decoder(named, false) : undefined
  if (known && !/^utf-?8$/i.test(named!)) return known.decode(bytes)
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    return text.includes("\0") && !TEXTUAL.test(type) ? undefined : text
  } catch {
    // A file is no text in another character set, whatever its bytes would spell.
    if (!TEXTUAL.test(type) || bytes.includes(0)) return
    return named ? bytes.toString("utf8") : new TextDecoder(FALLBACK).decode(bytes)
  }
}

/**
 * JSON, in which a whole number too large for a number stays as it was written, as text. `JSON.parse` would round it, and
 * the reference of an order would become that of another one.
 */
export function parseAnswer(text: string): Json {
  // Only a run of 16 digits can be too large, and the reviver makes parsing slower.
  if (!/\d{16}/.test(text)) return JSON.parse(text) as Json
  const keep = (_: string, value: unknown, context?: { source?: string }) =>
    typeof value === "number" && !Number.isSafeInteger(value) && /^-?\d+$/.test(context?.source ?? "") ? context!.source : value
  return JSON.parse(text, keep as (key: string, value: unknown) => unknown) as Json
}
